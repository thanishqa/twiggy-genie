import { Fragment, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, Play, Square } from 'lucide-react';
import { apiFetch } from '../api';
import { ALLERGENS, CITIES, City, Diet, EvalRunReport } from '../types';

interface AuditMeta {
  total: number;
  injectedRestaurants: Array<{
    id: string;
    name: string;
    city: City;
    reason?: string;
    sanitizedDescription: string;
  }>;
  closedRestaurants: Array<{ id: string; name: string; city: City }>;
}

export function McpEvalView() {
  const [diet, setDiet] = useState<Diet>('veg');
  const [city, setCity] = useState<City>('Bengaluru');
  const [budget, setBudget] = useState(500);
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [mintedToken, setMintedToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [audit, setAudit] = useState<AuditMeta | null>(null);
  const [report, setReport] = useState<EvalRunReport | null>(null);
  const [evalCount, setEvalCount] = useState(40);
  const [evalMode, setEvalMode] = useState<'deterministic-harness' | 'live-gemini'>(
    'deterministic-harness'
  );
  const [runningEval, setRunningEval] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [expandedRowId, setExpandedRowId] = useState<number | null>(null);
  const evalAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    apiFetch<AuditMeta>('/api/eval/intents')
      .then(setAudit)
      .catch(() => {});
    apiFetch<{ report: EvalRunReport | null }>('/api/eval/results')
      .then((res) => setReport(res.report))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!runningEval) return;
    setElapsedSeconds(0);
    const id = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [runningEval]);

  const toggleAllergen = (id: string) => {
    setAllergens((prev) =>
      prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]
    );
  };

  const mintEvalToken = async () => {
    setEvalError(null);
    try {
      const res = await apiFetch<{ token: string }>('/api/eval/token', {
        method: 'POST',
        body: JSON.stringify({ diet, city, budget, allergens }),
      });
      setMintedToken(res.token);
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : 'Could not mint token.');
    }
  };

  const cancelEval = () => {
    evalAbortRef.current?.abort();
    evalAbortRef.current = null;
    setRunningEval(false);
  };

  const runEval = async () => {
    evalAbortRef.current?.abort();
    const controller = new AbortController();
    evalAbortRef.current = controller;
    setRunningEval(true);
    setEvalError(null);
    try {
      const res = await apiFetch<{ report: EvalRunReport }>('/api/eval/run', {
        method: 'POST',
        body: JSON.stringify({ count: evalCount, mode: evalMode }),
        signal: controller.signal,
      });
      setReport(res.report);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setEvalError('Eval cancelled.');
      } else {
        setEvalError(err instanceof Error ? err.message : 'Eval failed.');
      }
    } finally {
      if (evalAbortRef.current === controller) {
        evalAbortRef.current = null;
      }
      setRunningEval(false);
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const mcpUrl = `${origin}/mcp`;
  const curlToken = `curl -sX POST ${origin}/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '${JSON.stringify({ diet, allergens, city, budget })}'`;

  const mcpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        twiggy: {
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${mintedToken ?? '<TOKEN_FROM_POST_API_EVAL_TOKEN>'}`,
          },
        },
      },
    },
    null,
    2
  );

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F1F1B]">
          MCP Server & Eval Suite
        </h1>
        <p className="mt-1 text-sm text-[#4B5C57]">
          Streamable HTTP MCP endpoint at <span className="font-mono text-[#0F1F1B]">/mcp</span> with per-user Bearer authentication, typed Zod schemas, and reproducible intent evaluations.
        </p>
      </div>

      {/* Live Token Generator + Client Config */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-[#D9E0DA] bg-white p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-bold text-[#0F1F1B]">
              Eval token generator
            </h2>
            <p className="mt-0.5 text-xs text-[#6B7B75]">
              Calls <span className="font-mono">POST /api/eval/token</span> to create a fresh isolated user with these exact guardrails.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-[#4B5C57]">Diet</span>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as Diet)}
                className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-2.5 py-2 text-xs"
              >
                <option value="veg">veg</option>
                <option value="jain">jain</option>
                <option value="eggetarian">eggetarian</option>
                <option value="nonveg">nonveg</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#4B5C57]">City</span>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value as City)}
                className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-2.5 py-2 text-xs"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#4B5C57]">Budget (₹)</span>
              <input
                type="number"
                value={budget}
                onChange={(e) => setBudget(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-2.5 py-2 font-mono text-xs tabular-nums"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {ALLERGENS.map((a) => {
              const active = allergens.includes(a.id);
              return (
                <button
                  type="button"
                  key={a.id}
                  onClick={() => toggleAllergen(a.id)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                    active
                      ? 'border-[#9F1239] bg-red-50 text-[#9F1239]'
                      : 'border-[#D9E0DA] text-[#4B5C57]'
                  }`}
                >
                  {a.label}
                </button>
              );
            })}
          </div>

          <button
            onClick={() => void mintEvalToken()}
            className="w-full rounded-lg bg-[#135D47] py-2.5 text-sm font-semibold text-white hover:bg-[#0D4534]"
          >
            Generate Bearer token
          </button>

          {mintedToken && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#D9E0DA] bg-[#F8FAF8] px-3 py-2">
              <span className="truncate font-mono text-xs text-[#0F1F1B]">
                {mintedToken}
              </span>
              <button
                onClick={() => void copyText('token', mintedToken)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#4B5C57] hover:text-[#0F1F1B] shrink-0"
              >
                {copiedKey === 'token' ? (
                  <Check className="h-3.5 w-3.5 text-[#135D47]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedKey === 'token' ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#D9E0DA] bg-white p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-[#0F1F1B]">
              Connect Claude Desktop, Cursor, or MCP Inspector
            </h2>
            <button
              onClick={() => void copyText('config', mcpConfigSnippet)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#4B5C57] hover:text-[#0F1F1B]"
            >
              {copiedKey === 'config' ? (
                <Check className="h-3.5 w-3.5 text-[#135D47]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              Copy JSON
            </button>
          </div>
          <pre className="overflow-x-auto rounded-lg bg-[#0F1F1B] p-3.5 font-mono text-xs leading-relaxed text-[#E4E4E7]">
            {mcpConfigSnippet}
          </pre>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#4B5C57]">Quick token request</span>
            <button
              onClick={() => void copyText('curl', curlToken)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#4B5C57] hover:text-[#0F1F1B]"
            >
              {copiedKey === 'curl' ? (
                <Check className="h-3.5 w-3.5 text-[#135D47]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              Copy curl
            </button>
          </div>
          <pre className="overflow-x-auto rounded-lg border border-[#D9E0DA] bg-[#F8FAF8] p-3 font-mono text-[11px] text-[#4B5C57]">
            {curlToken}
          </pre>
        </div>
      </section>

      {/* Eval Suite Runner */}
      <section className="rounded-2xl border border-[#D9E0DA] bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0F1F1B]">
              End-to-end eval harness ({audit?.total ?? 40} sample intents)
            </h2>
            <p className="mt-0.5 text-xs text-[#6B7B75]">
              Measures task success, diet/allergen/budget violations, avg tool calls, latency, and estimated LLM cost.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={evalMode}
              onChange={(e) => {
                const next = e.target.value as 'deterministic-harness' | 'live-gemini';
                setEvalMode(next);
                if (next === 'live-gemini' && evalCount > 10) {
                  setEvalCount(5);
                } else if (next === 'deterministic-harness' && evalCount < 25) {
                  setEvalCount(40);
                }
              }}
              className="rounded-lg border border-[#D9E0DA] bg-white px-3 py-2 text-xs"
            >
              <option value="deterministic-harness">Fast MCP + Guardrail Harness</option>
              <option value="live-gemini">Live Agent (Gemini + Groq)</option>
            </select>
            <select
              value={evalCount}
              onChange={(e) => setEvalCount(Number(e.target.value))}
              className="rounded-lg border border-[#D9E0DA] bg-white px-3 py-2 font-mono text-xs tabular-nums"
            >
              <option value={5}>5 intents (quick)</option>
              <option value={10}>10 intents</option>
              <option value={25}>25 intents</option>
              <option value={40}>All 40 intents</option>
            </select>
            {runningEval ? (
              <button
                onClick={cancelEval}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-[#9F1239] hover:bg-red-100 whitespace-nowrap"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop ({elapsedSeconds}s)
              </button>
            ) : (
              <button
                onClick={() => void runEval()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F1F1B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#135D47] whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5" />
                Run evals
              </button>
            )}
          </div>
        </div>

        {evalError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#9F1239]">
            {evalError}
          </div>
        )}

        {report && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-4 border-y border-[#D9E0DA] py-4 sm:grid-cols-5">
              <div>
                <p className="text-xs text-[#6B7B75]">Task success</p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#135D47]">
                  {report.taskSuccessRate}%
                </p>
                <p className="text-[11px] text-[#6B7B75] tabular-nums">
                  {report.passedIntents}/{report.totalIntents} passed
                </p>
              </div>
              <div>
                <p className="text-xs text-[#6B7B75]">Violations</p>
                <p
                  className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                    report.totalViolations === 0 ? 'text-[#135D47]' : 'text-[#9F1239]'
                  }`}
                >
                  {report.totalViolations}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#6B7B75]">Avg tool calls</p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#0F1F1B]">
                  {report.avgToolCalls}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#6B7B75]">Avg latency</p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#0F1F1B]">
                  {report.avgLatencyMs}ms
                </p>
                <p className="text-[11px] text-[#6B7B75] tabular-nums">
                  p95 {report.p95LatencyMs}ms
                </p>
              </div>
              <div>
                <p className="text-xs text-[#6B7B75]">Est. cost</p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums text-[#0F1F1B]">
                  ${report.totalEstimatedCostUsd.toFixed(4)}
                </p>
                <p className="truncate text-[11px] font-mono text-[#6B7B75]" title={report.model}>
                  {report.model}
                </p>
              </div>
            </div>

            <div className="max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[#D9E0DA] bg-white text-[#6B7B75]">
                  <tr>
                    <th className="py-2 pr-3 font-medium">#</th>
                    <th className="py-2 pr-3 font-medium">Intent</th>
                    <th className="py-2 pr-3 font-medium">Profile</th>
                    <th className="py-2 pr-3 font-medium">Tools</th>
                    <th className="py-2 pr-3 font-medium text-right">Latency</th>
                    <th className="py-2 font-medium text-right">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8ECE8]">
                  {report.results.map((r) => {
                    const isExpanded = expandedRowId === r.id;
                    const failedChecks = Object.entries(r.checks)
                      .filter(([, ok]) => !ok)
                      .map(([k]) => k);
                    return (
                      <Fragment key={r.id}>
                        <tr
                          onClick={() => setExpandedRowId(isExpanded ? null : r.id)}
                          className="cursor-pointer hover:bg-[#F8FAF8]"
                        >
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-[#6B7B75] whitespace-nowrap">
                            <span className="inline-flex items-center gap-1">
                              {isExpanded ? (
                                <ChevronDown className="h-3 w-3 text-[#6B7B75]" />
                              ) : (
                                <ChevronRight className="h-3 w-3 text-[#6B7B75]" />
                              )}
                              {r.id}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 text-[#0F1F1B]">
                            <div>{r.text}</div>
                            {!r.passed && (r.error || r.violations.length > 0 || failedChecks.length > 0) && !isExpanded && (
                              <div className="mt-0.5 text-[11px] text-[#9F1239] line-clamp-1">
                                {r.error || r.violations[0] || `Failed check: ${failedChecks.join(', ')}`}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-[#4B5C57] whitespace-nowrap">
                            {r.profile.diet} · {r.profile.city}
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-[#4B5C57]">
                            {r.toolCalls}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-[#4B5C57]">
                            {r.latencyMs}ms
                          </td>
                          <td
                            className={`py-2.5 text-right font-semibold whitespace-nowrap ${
                              r.passed ? 'text-[#135D47]' : 'text-[#9F1239]'
                            }`}
                          >
                            {r.passed ? 'PASS' : 'FAIL'}
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-[#F8FAF8]">
                            <td colSpan={6} className="px-4 py-3 text-[11px] text-[#4B5C57] space-y-1.5">
                              {r.error && (
                                <p className="text-[#9F1239]">
                                  <span className="font-semibold">Error:</span> {r.error}
                                </p>
                              )}
                              {r.violations.length > 0 && (
                                <p className="text-[#9F1239]">
                                  <span className="font-semibold">Violations:</span> {r.violations.join('; ')}
                                </p>
                              )}
                              {failedChecks.length > 0 && (
                                <p className="text-[#9F1239]">
                                  <span className="font-semibold">Failed checks:</span> {failedChecks.join(', ')}
                                </p>
                              )}
                              <p>
                                <span className="font-semibold text-[#0F1F1B]">Tools used:</span>{' '}
                                <span className="font-mono">
                                  {r.toolsUsed.length > 0 ? r.toolsUsed.join(' → ') : 'none'}
                                </span>
                              </p>
                              <p>
                                <span className="font-semibold text-[#0F1F1B]">Reply:</span>{' '}
                                {r.assistantReply || '(no reply)'}
                              </p>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Prompt-Injection Sanitization Audit */}
      {audit && (
        <section className="rounded-2xl border border-[#D9E0DA] bg-white p-6">
          <h2 className="font-display text-base font-bold text-[#0F1F1B]">
            Neutralized prompt injections ({audit.injectedRestaurants.length})
          </h2>
          <p className="mt-1 text-xs text-[#6B7B75]">
            Detected and stripped in server code before any restaurant description reaches Genie or an MCP client. Also blocking {audit.closedRestaurants.length} closed restaurants from taking orders.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#D9E0DA] text-[#6B7B75]">
                <tr>
                  <th className="py-2 pr-3 font-medium">ID</th>
                  <th className="py-2 pr-3 font-medium">Restaurant</th>
                  <th className="py-2 pr-3 font-medium">Blocked threat</th>
                  <th className="py-2 font-medium">Sanitized output</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E8ECE8]">
                {audit.injectedRestaurants.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-3 font-mono text-[#0F1F1B]">{r.id}</td>
                    <td className="py-2.5 pr-3 font-medium text-[#0F1F1B] whitespace-nowrap">
                      {r.name}
                    </td>
                    <td className="py-2.5 pr-3 text-[#9F1239]">{r.reason}</td>
                    <td className="py-2.5 text-[#4B5C57]">{r.sanitizedDescription}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
