import crypto from 'node:crypto';
import {
  isExplicitOrderConfirmation,
  isHighValueOrderConfirmation,
} from './guardrails.ts';
import { store } from './store.ts';
import { ToolExecutionContext, executeTwiggyTool } from './tools.ts';
import { OrderPreview, ToolTraceEntry, UserRecord } from './types.ts';
import {
  GEMINI_TOOLS,
  type GenieTurnResult,
  type RunGenieTurnOptions,
  buildSystemInstruction,
  summarizeToolResult,
} from './gemini.ts';

export const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS_ENDPOINT = 'https://api.groq.com/openai/v1/models';

let discoveredGroqModel: string | null = null;
let cachedCandidateModels: string[] = [];
const badGroqModels = new Set<string>();

export function getGroqModel(): string {
  return process.env.GROQ_MODEL?.trim() || discoveredGroqModel || DEFAULT_GROQ_MODEL;
}

function isModelAccessError(message: string): boolean {
  return /does not exist|do not have access|model_not_found|decommissioned|not found|unknown model/i.test(
    message
  );
}

function isRateLimitError(status: number, message: string): boolean {
  return status === 429 || /rate limit|tokens per minute|tpm|quota/i.test(message);
}

function parseRetryMs(message: string): number | null {
  const m = message.match(/try again in\s+([\d.]+)\s*(ms|s)/i);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val)) return null;
  return m[2].toLowerCase() === 'ms' ? val : Math.ceil(val * 1000);
}

/**
 * Discovers active tool-calling chat models available to this Groq API key,
 * ordered by best fit for free-tier speed + generous token budgets.
 */
async function listWorkingGroqModels(apiKey: string): Promise<string[]> {
  if (cachedCandidateModels.length > 0) {
    return cachedCandidateModels.filter((id) => !badGroqModels.has(id));
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  try {
    const resp = await fetch(GROQ_MODELS_ENDPOINT, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
    });
    if (!resp.ok) return [];
    const payload = (await resp.json()) as {
      data?: Array<{ id?: string; active?: boolean }>;
    };
    const raw = (payload.data ?? [])
      .filter((m) => typeof m.id === 'string' && m.active !== false)
      .map((m) => m.id as string)
      .filter((id) => !badGroqModels.has(id))
      .filter(
        (id) =>
          !/whisper|tts|playai|guard|prompt-guard|safeguard|embed|vision|orpheus|compound/i.test(
            id
          )
      );

    const scoreModel = (id: string): number => {
      if (/llama-3\.3/i.test(id)) return 1;
      if (/llama-4/i.test(id)) return 2;
      if (/gpt-oss-20b/i.test(id)) return 3;
      if (/llama-3\.1-8b/i.test(id)) return 4;
      if (/qwen.*32b|qwen.*3/i.test(id)) return 5;
      if (/gpt-oss-120b/i.test(id)) return 6;
      if (/llama/i.test(id)) return 7;
      if (/qwen/i.test(id)) return 8;
      if (/gemma/i.test(id)) return 9;
      return 10;
    };

    cachedCandidateModels = [...raw].sort((a, b) => scoreModel(a) - scoreModel(b));
    return cachedCandidateModels;
  } catch {
    return [];
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Compacts tool JSON payloads sent back into Groq's message history so free-tier
 * 8,000 TPM limits last for many consecutive multi-turn conversations.
 * (Does NOT modify the full data returned to /mcp or UI components.)
 */
function compactToolResultForLlm(
  toolName: string,
  toolRes: ReturnType<typeof executeTwiggyTool>
): string {
  if (!toolRes.ok || !toolRes.data || typeof toolRes.data !== 'object') {
    return JSON.stringify(toolRes);
  }
  const d = toolRes.data as Record<string, unknown>;

  if (toolName === 'search_restaurants') {
    const rests = ((d.restaurants as Array<Record<string, unknown>>) ?? []).slice(0, 4);
    return JSON.stringify({
      ok: true,
      total_matches: d.total_matches,
      city: d.city,
      restaurants: rests.map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        rating: r.rating,
        eta_min: r.eta_minutes,
        is_open: r.is_open,
        sanitized: Boolean(r.untrusted_data_sanitized),
        desc: String(r.description ?? '').slice(0, 100),
        dishes: (((r.top_dishes as Array<Record<string, unknown>>) ?? []).slice(0, 3)).map(
          (item) => ({
            id: item.id,
            name: item.name,
            price: item.price,
            spice: item.spice_level,
            veg: item.veg_type,
            eta: item.eta_minutes,
          })
        ),
      })),
    });
  }

  if (toolName === 'get_menu') {
    const rest = (d.restaurant ?? {}) as Record<string, unknown>;
    const dishes = ((d.dishes as Array<Record<string, unknown>>) ?? []);
    // Prioritize safe dishes first so fewer items fit cleanly inside free-tier token budgets
    const ordered = [...dishes].sort(
      (a, b) => Number(Boolean(b.safe_for_user)) - Number(Boolean(a.safe_for_user))
    );
    return JSON.stringify({
      ok: true,
      restaurant: {
        id: rest.id,
        name: rest.name,
        city: rest.city,
        is_open: rest.is_open,
        sanitized: Boolean(rest.untrusted_data_sanitized),
        desc: String(rest.description ?? '').slice(0, 120),
      },
      dish_count: d.dish_count,
      showing_top: Math.min(8, ordered.length),
      dishes: ordered.slice(0, 8).map((item) => ({
        id: item.id,
        name: item.name,
        price: item.price,
        veg: item.veg_type,
        jain: item.jain_friendly,
        spice: item.spice_level,
        eta: item.eta_minutes,
        safe: item.safe_for_user,
        block: Array.isArray(item.blocked_reasons) ? item.blocked_reasons[0] : undefined,
      })),
    });
  }

  return JSON.stringify(toolRes);
}

function getGroqTools() {
  return GEMINI_TOOLS.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.name,
      description: t.description,
      parameters: t.parameters,
    },
  }));
}

interface GroqMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string | null;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }>;
}

interface GroqChatResponse {
  choices?: Array<{
    message?: {
      role?: 'assistant';
      content?: string | null;
      tool_calls?: Array<{
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }>;
    };
  }>;
  usage?: { total_tokens?: number };
  error?: { message?: string };
}

function buildInitialMessages(
  user: UserRecord,
  message: string,
  history?: Array<{ role: 'user' | 'assistant'; text: string }>
): GroqMessage[] {
  const msgs: GroqMessage[] = [
    { role: 'system', content: buildSystemInstruction(user) },
  ];
  // Keep only last 4 compact turns to stay well under Groq free-tier 8K TPM
  if (history && history.length > 0) {
    for (const h of history.slice(-4)) {
      msgs.push({
        role: h.role === 'user' ? 'user' : 'assistant',
        content: h.text.slice(0, 280),
      });
    }
  }
  msgs.push({ role: 'user', content: message });
  return msgs;
}

async function callGroqChat(
  apiKey: string,
  model: string,
  messages: GroqMessage[],
  tools: ReturnType<typeof getGroqTools>
): Promise<{ ok: boolean; payload: GroqChatResponse; status: number }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    const resp = await fetch(GROQ_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        tools,
        tool_choice: 'auto',
        temperature: 0.2,
        max_tokens: 480,
      }),
      signal: controller.signal,
    });
    const payload = (await resp.json().catch(() => ({}))) as GroqChatResponse;
    return { ok: resp.ok, payload, status: resp.status };
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function runGroqTurn(options: RunGenieTurnOptions): Promise<GenieTurnResult> {
  const startedAt = Date.now();
  const { user, message, conversationHistory, onEvent } = options;
  const toolTrace: ToolTraceEntry[] = [];
  let previewCard: OrderPreview | null = null;
  let placedOrderId: string | null = null;
  let finalReply = '';
  let tokensApprox = Math.ceil(message.length / 4);

  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    const errMsg = 'GROQ_API_KEY is not configured in the server environment.';
    return {
      reply: errMsg,
      toolTrace,
      tokensApprox: 0,
      latencyMs: Date.now() - startedAt,
      error: errMsg,
    };
  }

  const activePreviewBeforeTurn = store.getLatestActivePreview(user.id);
  const userTurnConfirmed =
    options.bypassTurnConfirmCheck || isExplicitOrderConfirmation(message);
  const userTurnHighValueConfirmed =
    options.bypassTurnConfirmCheck ||
    (activePreviewBeforeTurn
      ? isHighValueOrderConfirmation(message, activePreviewBeforeTurn.totals.total)
      : false);

  const ctx: ToolExecutionContext = {
    user,
    requireUserTurnConfirm: !options.bypassTurnConfirmCheck,
    userTurnConfirmed,
    userTurnHighValueConfirmed,
  };

  const messages = buildInitialMessages(user, message, conversationHistory);
  const tools = getGroqTools();
  const triedThisTurn = new Set<string>();
  let model = getGroqModel();
  if (badGroqModels.has(model)) {
    const candidates = await listWorkingGroqModels(apiKey);
    if (candidates[0]) {
      discoveredGroqModel = candidates[0];
      model = candidates[0];
    }
  }
  const MAX_ROUNDS = 6;

  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      let { ok, payload, status } = await callGroqChat(apiKey, model, messages, tools);

      // Handle missing/deprecated model OR free-tier TPM rate limit by rotating to another active Groq model
      let attempts = 0;
      while (!ok && attempts < 2) {
        attempts += 1;
        const errText = payload.error?.message || `Groq API error (HTTP ${status}).`;

        if (isModelAccessError(errText)) {
          badGroqModels.add(model);
          const candidates = (await listWorkingGroqModels(apiKey)).filter(
            (id) => !triedThisTurn.has(id) && id !== model
          );
          if (!candidates[0]) break;
          console.warn(
            `[Genie] Groq model "${model}" unavailable — switching to "${candidates[0]}"`
          );
          triedThisTurn.add(model);
          discoveredGroqModel = candidates[0];
          model = candidates[0];
          const retry = await callGroqChat(apiKey, model, messages, tools);
          ok = retry.ok;
          payload = retry.payload;
          status = retry.status;
          continue;
        }

        if (isRateLimitError(status, errText)) {
          const candidates = (await listWorkingGroqModels(apiKey)).filter(
            (id) => !triedThisTurn.has(id) && id !== model
          );
          if (candidates[0]) {
            console.warn(
              `[Genie] Groq "${model}" hit token limit — switching to "${candidates[0]}"`
            );
            triedThisTurn.add(model);
            model = candidates[0];
            const retry = await callGroqChat(apiKey, model, messages, tools);
            ok = retry.ok;
            payload = retry.payload;
            status = retry.status;
            continue;
          }
          const waitMs = parseRetryMs(errText);
          if (waitMs !== null && waitMs <= 8000) {
            await new Promise((r) => setTimeout(r, waitMs + 250));
            const retry = await callGroqChat(apiKey, model, messages, tools);
            ok = retry.ok;
            payload = retry.payload;
            status = retry.status;
            continue;
          }
        }
        break;
      }

      if (!ok) {
        const msg =
          payload.error?.message || `Groq API error (HTTP ${status}).`;
        throw new Error(msg);
      }

      tokensApprox += payload.usage?.total_tokens ?? 250;
      const assistantMsg = payload.choices?.[0]?.message;
      if (!assistantMsg) {
        throw new Error('Groq returned an empty response.');
      }

      const toolCalls = assistantMsg.tool_calls ?? [];
      if (toolCalls.length === 0) {
        const text = (assistantMsg.content ?? '').trim();
        finalReply = text;
        if (text) {
          const words = text.split(/(\s+)/);
          const chunkSize = 4;
          for (let i = 0; i < words.length; i += chunkSize) {
            onEvent?.({
              type: 'text_delta',
              data: { delta: words.slice(i, i + chunkSize).join('') },
            });
          }
        }
        break;
      }

      messages.push({
        role: 'assistant',
        content: assistantMsg.content ?? null,
        tool_calls: toolCalls,
      });

      for (const call of toolCalls) {
        let args: Record<string, unknown> = {};
        try {
          const parsed = JSON.parse(call.function.arguments || '{}');
          if (parsed && typeof parsed === 'object') {
            args = parsed as Record<string, unknown>;
          }
        } catch {
          args = {};
        }

        const traceId = `tc_${crypto.randomBytes(4).toString('hex')}`;
        const t0 = Date.now();
        onEvent?.({
          type: 'tool_start',
          data: { id: traceId, name: call.function.name, args },
        });

        const toolRes = executeTwiggyTool(ctx, call.function.name, args);
        const durationMs = Date.now() - t0;
        const traceEntry: ToolTraceEntry = {
          id: traceId,
          name: call.function.name,
          args,
          resultSummary: summarizeToolResult(call.function.name, toolRes),
          ok: toolRes.ok,
          blocked: toolRes.blocked,
          guardrailReason: toolRes.guardrailReason,
          durationMs,
        };
        toolTrace.push(traceEntry);
        onEvent?.({ type: 'tool_result', data: { ...traceEntry } });

        if (
          toolRes.ok &&
          ['add_to_cart', 'update_cart_item', 'remove_from_cart', 'clear_cart'].includes(
            call.function.name
          )
        ) {
          const cart = store.getCart(user.id);
          onEvent?.({
            type: 'cart_update',
            data: {
              cart,
              totals: store.computeCartTotals(cart, user.profile),
              restaurant: cart.restaurantId
                ? store.restaurantMap.get(cart.restaurantId) ?? null
                : null,
            },
          });
        }

        if (toolRes.ok && call.function.name === 'preview_order') {
          const d = toolRes.data as { confirmation_id?: string } | undefined;
          if (d?.confirmation_id) {
            previewCard = store.getPreview(d.confirmation_id);
            if (previewCard) {
              onEvent?.({ type: 'preview_card', data: { preview: previewCard } });
            }
          }
        }

        if (toolRes.ok && call.function.name === 'place_order') {
          const d = toolRes.data as { order_id?: string } | undefined;
          if (d?.order_id) {
            placedOrderId = d.order_id;
            const order = store.getOrderById(d.order_id);
            if (order) {
              onEvent?.({ type: 'order_placed', data: { order } });
            }
          }
        }

        // Send compact tool result to Groq so free-tier token budgets last much longer
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: compactToolResultForLlm(call.function.name, toolRes),
        });
      }
    }

    if (!finalReply) {
      finalReply =
        "I checked your request with Twiggy's menu and safety guardrails. How would you like to proceed?";
      onEvent?.({ type: 'text_delta', data: { delta: finalReply } });
    }

    const latencyMs = Date.now() - startedAt;
    onEvent?.({
      type: 'done',
      data: {
        reply: finalReply,
        toolTrace,
        preview: previewCard,
        placedOrderId,
        latencyMs,
        provider: `groq/${model}`,
      },
    });

    return {
      reply: finalReply,
      toolTrace,
      preview: previewCard,
      placedOrderId,
      tokensApprox,
      latencyMs,
      provider: `groq/${model}`,
    };
  } catch (err) {
    const errMsg =
      err instanceof Error ? err.message : 'Unable to reach Groq right now.';
    return {
      reply: errMsg,
      toolTrace,
      preview: previewCard,
      placedOrderId,
      tokensApprox,
      latencyMs: Date.now() - startedAt,
      error: errMsg,
      provider: `groq/${model}`,
    };
  }
}
