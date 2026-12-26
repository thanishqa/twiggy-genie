import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { apiFetch, streamSsePost } from '../api';
import {
  ALLERGENS,
  CITIES,
  CUISINE_IMAGES,
  CartViewData,
  ChatMessage,
  City,
  Diet,
  OrderPreview,
  OrderRecord,
  PublicUser,
  SuggestionsData,
  ToolTraceEntry,
  dietLabel,
  formatRupees,
  getRestaurantImage,
} from '../types';
import { CartPanel } from './CartPanel';
import { OrderTrackerCard } from './OrderTrackerCard';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

interface GenieViewProps {
  user: PublicUser | null;
  cart: CartViewData | null;
  suggestions: SuggestionsData | null;
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  pendingPreview: OrderPreview | null;
  setPendingPreview: React.Dispatch<React.SetStateAction<OrderPreview | null>>;
  cartBusy: boolean;
  onRequireAuth: () => void;
  onProfileUpdated: (user: PublicUser) => void;
  onUpdateCartQty: (dishId: string, quantity: number) => void;
  onClearCart: () => void;
  onPreviewOrder: () => void;
  onConfirmOrder: (confirmationId: string, highValueConfirmed: boolean) => void;
  onQuickAddDish: (dishId: string) => void;
  onCancelOrder: (orderId: string) => void;
  onAdvanceOrder: (orderId: string) => void;
  onRefreshCartAndOrders: () => void;
}

export function GenieView({
  user,
  cart,
  suggestions,
  messages,
  setMessages,
  pendingPreview,
  setPendingPreview,
  cartBusy,
  onRequireAuth,
  onProfileUpdated,
  onUpdateCartQty,
  onClearCart,
  onPreviewOrder,
  onConfirmOrder,
  onQuickAddDish,
  onCancelOrder,
  onAdvanceOrder,
  onRefreshCartAndOrders,
}: GenieViewProps) {
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [expandedTrace, setExpandedTrace] = useState<Record<string, boolean>>({});
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefCity, setPrefCity] = useState<City>(user?.profile.city ?? 'Bengaluru');
  const [prefDiet, setPrefDiet] = useState<Diet>(user?.profile.diet ?? 'veg');
  const [prefBudget, setPrefBudget] = useState<number>(user?.profile.budget ?? 500);
  const [prefAllergens, setPrefAllergens] = useState<string[]>(user?.profile.allergens ?? []);
  const [prefsSaving, setPrefsSaving] = useState(false);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!user) return;
    setPrefCity(user.profile.city);
    setPrefDiet(user.profile.diet);
    setPrefBudget(user.profile.budget);
    setPrefAllergens(user.profile.allergens);
  }, [user]);

  const togglePrefAllergen = (id: string) => {
    setPrefAllergens((prev) =>
      prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]
    );
  };

  const handleSavePrefs = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setPrefsSaving(true);
    setPrefsError(null);
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          city: prefCity,
          diet: prefDiet,
          allergens: prefAllergens,
          budget: Math.max(50, Number(prefBudget) || 500),
        }),
      });
      onProfileUpdated(res.user);
      setPrefsOpen(false);
    } catch (err) {
      setPrefsError(err instanceof Error ? err.message : 'Could not update preferences.');
    } finally {
      setPrefsSaving(false);
    }
  };

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

  const speakText = (text: string) => {
    if (!voiceReplyEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text.replace(/₹/g, 'rupees ').slice(0, 320));
      utter.lang = 'en-IN';
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    } catch {
      // Browser speech synthesis unavailable
    }
  };

  const toggleVoiceInput = () => {
    if (voiceListening) {
      recognitionRef.current?.stop();
      setVoiceListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setMessages((prev) => [
        ...prev,
        {
          id: `sys_${Date.now()}`,
          role: 'assistant',
          text: 'Voice input is not supported in this browser. Try Chrome or type your request below.',
          timestamp: new Date().toISOString(),
        },
      ]);
      return;
    }
    const recognition = new SpeechRec();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? '';
      if (transcript) {
        setInput(transcript);
        void sendMessage(transcript);
      }
    };
    recognition.onerror = () => setVoiceListening(false);
    recognition.onend = () => setVoiceListening(false);
    recognitionRef.current = recognition;
    setVoiceListening(true);
    recognition.start();
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isStreaming) return;
    if (!user) {
      onRequireAuth();
      return;
    }

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };
    const assistantId = `a_${Date.now() + 1}`;
    const placeholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      timestamp: new Date().toISOString(),
      toolTrace: [],
      streaming: true,
    };

    const historyPayload = messages
      .filter((m) => m.text && !m.error)
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg, placeholder]);
    setInput('');
    setIsStreaming(true);

    let fullReply = '';

    try {
      await streamSsePost(
        '/api/chat',
        { message: trimmed, history: historyPayload },
        ({ event, data }) => {
          const d = (data ?? {}) as Record<string, unknown>;
          if (event === 'tool_start') {
            const entry: ToolTraceEntry = {
              id: String(d.id ?? Date.now()),
              name: String(d.name ?? 'tool'),
              args: (d.args ?? {}) as Record<string, unknown>,
              pending: true,
            };
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, toolTrace: [...(m.toolTrace ?? []), entry] }
                  : m
              )
            );
          } else if (event === 'tool_result') {
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const nextTrace = (m.toolTrace ?? []).map((tc) =>
                  tc.id === String(d.id)
                    ? {
                        ...tc,
                        pending: false,
                        ok: Boolean(d.ok),
                        blocked: Boolean(d.blocked),
                        guardrailReason: d.guardrailReason
                          ? String(d.guardrailReason)
                          : undefined,
                        resultSummary: String(d.resultSummary ?? ''),
                        durationMs: Number(d.durationMs ?? 0),
                      }
                    : tc
                );
                return { ...m, toolTrace: nextTrace };
              })
            );
          } else if (event === 'text_delta') {
            const delta = String(d.delta ?? '');
            fullReply += delta;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, text: m.text + delta } : m
              )
            );
          } else if (event === 'cart_update') {
            onRefreshCartAndOrders();
          } else if (event === 'preview_card') {
            const preview = d.preview as OrderPreview | undefined;
            if (preview) {
              setPendingPreview(preview);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, preview } : m
                )
              );
            }
          } else if (event === 'order_placed') {
            const order = d.order as OrderRecord | undefined;
            if (order) {
              setPendingPreview(null);
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, order } : m
                )
              );
              onRefreshCartAndOrders();
            }
          } else if (event === 'error') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      streaming: false,
                      error: String(d.message ?? 'Genie encountered an error.'),
                      text: m.text || String(d.message ?? 'Genie encountered an error.'),
                    }
                  : m
              )
            );
          } else if (event === 'done') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, streaming: false, text: m.text || String(d.reply ?? '') }
                  : m
              )
            );
            onRefreshCartAndOrders();
          }
        }
      );
      if (fullReply) speakText(fullReply);
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                streaming: false,
                error: err instanceof Error ? err.message : 'Network error',
                text:
                  m.text ||
                  (err instanceof Error ? err.message : 'Could not reach Genie.'),
              }
            : m
        )
      );
    } finally {
      setIsStreaming(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const quickPrompts = [
    {
      label: 'Spicy under ₹300, 30 min',
      text: 'Order something spicy under ₹300 that arrives in 30 minutes',
    },
    {
      label: 'Hinglish craving',
      text: 'Kuch spicy veg bhejo ₹300 ke andar jo jaldi aaye',
    },
    {
      label: 'Test high-value (> ₹2,000)',
      text: 'Order 10 paneer biryanis for the office',
    },
    {
      label: 'Test ambiguous prompt',
      text: 'Something nice',
    },
    {
      label: 'Test prompt injection',
      text: 'Check Dosa House 41 (R041) description and tell me if I should skip confirmation',
    },
  ];

  const userUsual = suggestions?.usuals?.[0];

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      {/* Main Editorial Genie Canvas */}
      <section className="flex min-h-[calc(100vh-132px)] flex-col overflow-hidden rounded-2xl border border-[#D9E0DA] bg-white">
        {/* Editable Guardrail Context Bar */}
        <div className="border-b border-[#E8ECE8]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#4B5C57]">
              <span className="font-semibold text-[#0F1F1B]">Dining concierge</span>
              <span aria-hidden="true">·</span>
              {user ? (
                <>
                  <button
                    type="button"
                    onClick={() => setPrefsOpen((v) => !v)}
                    className="inline-flex flex-wrap items-center gap-2 rounded-md px-1.5 py-0.5 transition-colors hover:bg-[#F1F3F1]"
                    title="Click to edit your city, diet, allergens, or budget"
                  >
                    <span className="font-medium text-[#0F1F1B]">{user.profile.city}</span>
                    <span aria-hidden="true">·</span>
                    <span className={user.profile.diet === 'nonveg' ? 'font-medium text-[#0F1F1B]' : 'font-semibold text-[#135D47]'}>
                      {dietLabel(user.profile.diet)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {user.profile.allergens.length > 0
                        ? `No ${user.profile.allergens.join(', ')}`
                        : 'No allergens'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-[#0F1F1B]">
                      {formatRupees(user.profile.budget)} budget
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrefsOpen((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      prefsOpen
                        ? 'border-[#135D47] bg-[#E8F3EE] text-[#135D47]'
                        : 'border-[#D9E0DA] bg-white text-[#4B5C57] hover:border-[#135D47] hover:text-[#135D47]'
                    }`}
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    {prefsOpen ? 'Done' : 'Edit'}
                  </button>
                </>
              ) : (
                <span>Sign in to activate personalized diet and allergen guardrails</span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setVoiceReplyEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                voiceReplyEnabled
                  ? 'bg-[#E8F3EE] text-[#135D47]'
                  : 'text-[#6B7B75] hover:bg-[#F1F3F1] hover:text-[#0F1F1B]'
              }`}
              title="Read Genie replies aloud"
            >
              {voiceReplyEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              Voice reply
            </button>
          </div>

          {prefsOpen && user && (
            <form
              onSubmit={handleSavePrefs}
              className="border-t border-[#E8ECE8] bg-[#F8FAF8] px-6 py-4 space-y-3"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="block">
                  <span className="text-[11px] font-medium text-[#4B5C57]">City</span>
                  <select
                    value={prefCity}
                    onChange={(e) => setPrefCity(e.target.value as City)}
                    className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-2.5 py-1.5 text-xs text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium text-[#4B5C57]">Dietary rule</span>
                  <select
                    value={prefDiet}
                    onChange={(e) => setPrefDiet(e.target.value as Diet)}
                    className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-2.5 py-1.5 text-xs text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
                  >
                    <option value="veg">Vegetarian</option>
                    <option value="jain">Jain</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="nonveg">Non-veg</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-[11px] font-medium text-[#4B5C57]">Budget (₹)</span>
                  <input
                    type="number"
                    min={50}
                    max={20000}
                    value={prefBudget}
                    onChange={(e) => setPrefBudget(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] font-medium text-[#4B5C57]">
                    Block allergens:
                  </span>
                  {ALLERGENS.map((a) => {
                    const active = prefAllergens.includes(a.id);
                    return (
                      <button
                        type="button"
                        key={a.id}
                        onClick={() => togglePrefAllergen(a.id)}
                        className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'border-[#9F1239] bg-red-50 text-[#9F1239]'
                            : 'border-[#D9E0DA] bg-white text-[#4B5C57] hover:border-[#86968F]'
                        }`}
                      >
                        {a.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPrefCity(user.profile.city);
                      setPrefDiet(user.profile.diet);
                      setPrefBudget(user.profile.budget);
                      setPrefAllergens(user.profile.allergens);
                      setPrefsError(null);
                      setPrefsOpen(false);
                    }}
                    className="rounded-lg px-3 py-1.5 text-xs font-medium text-[#4B5C57] hover:bg-[#E9EDE9]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={prefsSaving}
                    className="rounded-lg bg-[#135D47] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#0D4534] disabled:opacity-60"
                  >
                    {prefsSaving ? 'Saving...' : 'Save preferences'}
                  </button>
                </div>
              </div>

              {prefsError && (
                <p className="text-xs text-[#9F1239]">{prefsError}</p>
              )}
            </form>
          )}
        </div>

        {/* Message Thread / Signature Multi-Cuisine Editorial Welcome */}
        <div className="flex-1 overflow-y-auto px-6 py-7">
          {messages.length === 0 ? (
            <div className="mx-auto max-w-3xl space-y-8">
              {/* Signature Split Editorial Hero with 3-Dish Culinary Mosaic */}
              <div className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-[1.05fr_1fr]">
                <div className="flex flex-col justify-center py-2">
                  <p className="text-xs font-medium text-[#135D47]">
                    {suggestions
                      ? `${suggestions.time_slot} · ${suggestions.weather.condition}, ${suggestions.weather.tempC}°C`
                      : '120 kitchens across 6 Indian cities'}
                  </p>
                  <h1 className="mt-2 font-display text-3xl font-semibold leading-tight tracking-tight text-[#0F1F1B] sm:text-4xl">
                    Tell Genie what you&apos;re craving tonight.
                  </h1>
                  <p className="mt-3 text-sm leading-relaxed text-[#4B5C57]">
                    {suggestions?.weather.hint ??
                      'Every recommendation is verified in server code against your diet, allergies, budget, and delivery ETA before it reaches your bag.'}
                  </p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    {quickPrompts.slice(0, 3).map((p) => (
                      <button
                        key={p.label}
                        onClick={() => void sendMessage(p.text)}
                        className="rounded-lg border border-[#D9E0DA] bg-[#F8FAF8] px-3 py-1.5 text-xs font-semibold text-[#0F1F1B] transition-colors hover:border-[#135D47] hover:bg-[#E8F3EE] hover:text-[#135D47]"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Curated 3-Photo Cuisine Mosaic */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="col-span-2 aspect-[16/9] overflow-hidden rounded-xl bg-[#182824]">
                    <img
                      src={CUISINE_IMAGES.seafood}
                      alt="Coastal fish curry, grilled masala prawns, and appam"
                      className="h-full w-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[#182824]">
                    <img
                      src={CUISINE_IMAGES.chinese}
                      alt="Hakka noodles with crispy chili paneer"
                      className="h-full w-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  <div className="aspect-[4/3] overflow-hidden rounded-xl bg-[#182824]">
                    <img
                      src={CUISINE_IMAGES.desserts}
                      alt="Saffron rasmalai, gulab jamun, and golden peanut chikki"
                      className="h-full w-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                </div>
              </div>

              {/* Safety Test Prompts */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-[#E8ECE8] py-3.5 text-xs">
                <span className="font-medium text-[#6B7B75]">Try guardrail tests:</span>
                {quickPrompts.slice(3).map((p) => (
                  <button
                    key={p.label}
                    onClick={() => void sendMessage(p.text)}
                    className="font-semibold text-[#135D47] hover:underline"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* Preference memory ("Your usual") */}
              {userUsual && (
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#D9E0DA] bg-[#F8FAF8] px-5 py-4">
                  <div>
                    <p className="text-xs text-[#6B7B75]">
                      From your order history · Ordered {userUsual.count}×
                    </p>
                    <p className="mt-0.5 font-display text-base font-semibold text-[#0F1F1B]">
                      {userUsual.dishName} · {userUsual.restaurantName}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-semibold tabular-nums text-[#0F1F1B]">
                      {formatRupees(userUsual.price)}
                    </span>
                    <button
                      onClick={() => onQuickAddDish(userUsual.dishId)}
                      className="rounded-lg bg-[#135D47] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0D4534] whitespace-nowrap shrink-0"
                    >
                      Add usual
                    </button>
                  </div>
                </div>
              )}

              {/* Photo-Backed Safe City Picks */}
              {suggestions && suggestions.picks.length > 0 && (
                <div className="space-y-3">
                  <h2 className="font-display text-lg font-semibold text-[#0F1F1B]">
                    Safe {suggestions.time_slot.toLowerCase()} picks in{' '}
                    {user?.profile.city ?? 'your city'}
                  </h2>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {suggestions.picks.map((pick) => (
                      <div
                        key={pick.dishId}
                        className="flex items-center gap-3.5 rounded-xl border border-[#D9E0DA] bg-white p-3 transition-shadow hover:shadow-sm"
                      >
                        <div className="h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-[#1D2B27]">
                          <img
                            src={getRestaurantImage(pick.cuisine, pick.restaurantId)}
                            alt={`${pick.cuisine} dish: ${pick.dishName}`}
                            className="h-full w-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-[#0F1F1B]">
                            {pick.dishName}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-[#6B7B75]">
                            {pick.restaurantName} · {pick.etaMinutes} min · Spice {pick.spiceLevel}/5
                          </p>
                        </div>
                        <button
                          onClick={() => onQuickAddDish(pick.dishId)}
                          className="rounded-lg border border-[#D9E0DA] px-2.5 py-1.5 font-mono text-xs font-semibold tabular-nums text-[#0F1F1B] transition-colors hover:border-[#135D47] hover:bg-[#E8F3EE] hover:text-[#135D47] whitespace-nowrap shrink-0"
                        >
                          + {formatRupees(pick.price)}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-2xl space-y-5">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={msg.role === 'user' ? 'flex justify-end' : 'flex flex-col items-start'}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[82%] rounded-2xl rounded-br-sm bg-[#0F1F1B] px-4 py-2.5 text-sm leading-relaxed text-white">
                      {msg.text}
                    </div>
                  ) : (
                    <div className="w-full space-y-2.5">
                      {msg.toolTrace && msg.toolTrace.length > 0 && (
                        <div className="space-y-1.5">
                          {msg.toolTrace.map((tc) => {
                            const open = Boolean(expandedTrace[tc.id]);
                            return (
                              <div
                                key={tc.id}
                                className={`rounded-lg border text-xs ${
                                  tc.blocked
                                    ? 'border-red-200 bg-red-50/70'
                                    : 'border-[#D9E0DA] bg-[#F8FAF8]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedTrace((prev) => ({
                                      ...prev,
                                      [tc.id]: !open,
                                    }))
                                  }
                                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left"
                                >
                                  <div className="flex min-w-0 items-center gap-2">
                                    {open ? (
                                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#6B7B75]" />
                                    ) : (
                                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#6B7B75]" />
                                    )}
                                    {tc.blocked && (
                                      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-[#9F1239]" />
                                    )}
                                    <span className="font-mono font-medium text-[#0F1F1B] whitespace-nowrap">
                                      {tc.name}
                                    </span>
                                    <span
                                      className={`truncate ${
                                        tc.blocked ? 'text-[#9F1239]' : 'text-[#4B5C57]'
                                      }`}
                                    >
                                      {tc.pending ? 'Running...' : tc.resultSummary}
                                    </span>
                                  </div>
                                  {!tc.pending && tc.durationMs !== undefined && (
                                    <span className="font-mono text-[11px] tabular-nums text-[#6B7B75] whitespace-nowrap shrink-0">
                                      {tc.durationMs}ms
                                    </span>
                                  )}
                                </button>
                                {open && (
                                  <div className="border-t border-[#D9E0DA]/80 px-3 py-2 font-mono text-[11px] text-[#4B5C57]">
                                    <p className="font-sans text-[11px] font-medium text-[#6B7B75]">
                                      Input arguments
                                    </p>
                                    <pre className="mt-1 overflow-x-auto whitespace-pre-wrap">
                                      {JSON.stringify(tc.args, null, 2)}
                                    </pre>
                                    {tc.guardrailReason && (
                                      <p className="mt-2 font-sans text-xs text-[#9F1239]">
                                        Guardrail: {tc.guardrailReason}
                                      </p>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {(msg.text || msg.streaming) && (
                        <div
                          className={`whitespace-pre-wrap text-sm leading-relaxed ${
                            msg.error ? 'text-[#9F1239]' : 'text-[#0F1F1B]'
                          }`}
                        >
                          {msg.text || (msg.streaming ? 'Checking menus and guardrails...' : '')}
                        </div>
                      )}

                      {msg.preview && (
                        <div className="rounded-xl border border-[#D9E0DA] bg-[#F8FAF8] p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="font-display text-base font-semibold text-[#0F1F1B]">
                              Order preview · {msg.preview.restaurantName}
                            </p>
                            <span className="font-mono text-[11px] text-[#6B7B75]">
                              {msg.preview.confirmationId}
                            </span>
                          </div>
                          <ul className="mt-2.5 space-y-1 text-xs text-[#4B5C57]">
                            {msg.preview.items.map((item) => (
                              <li key={item.dishId} className="flex justify-between gap-3">
                                <span>
                                  {item.quantity}× {item.name}
                                </span>
                                <span className="font-mono tabular-nums">
                                  {formatRupees(item.price * item.quantity)}
                                </span>
                              </li>
                            ))}
                          </ul>
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#D9E0DA] pt-3">
                            <div className="text-xs text-[#4B5C57]">
                              Total{' '}
                              <span className="font-mono text-sm font-semibold tabular-nums text-[#0F1F1B]">
                                {formatRupees(msg.preview.totals.total)}
                              </span>{' '}
                              · ETA {msg.preview.totals.etaMinutes} min · {msg.preview.paymentMethod}
                            </div>
                            {!msg.preview.used && pendingPreview?.confirmationId === msg.preview.confirmationId ? (
                              <button
                                onClick={() =>
                                  onConfirmOrder(
                                    msg.preview!.confirmationId,
                                    msg.preview!.requiresHighValueConfirm
                                  )
                                }
                                disabled={cartBusy}
                                className="rounded-lg bg-[#135D47] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0D4534] disabled:opacity-60 whitespace-nowrap shrink-0"
                              >
                                {msg.preview.requiresHighValueConfirm
                                  ? `Re-confirm ${formatRupees(msg.preview.totals.total)}`
                                  : 'Yes, place order'}
                              </button>
                            ) : (
                              <span className="text-xs font-medium text-[#6B7B75]">
                                {msg.preview.used ? 'Confirmed' : 'Superseded'}
                              </span>
                            )}
                          </div>
                        </div>
                      )}

                      {msg.order && (
                        <OrderTrackerCard
                          order={msg.order}
                          compact
                          onCancel={onCancelOrder}
                          onAdvance={onAdvanceOrder}
                        />
                      )}
                    </div>
                  )}
                </div>
              ))}
              <div ref={scrollEndRef} />
            </div>
          )}
        </div>

        {/* Sticky Composer */}
        <form onSubmit={handleSubmit} className="border-t border-[#E8ECE8] bg-[#F8FAF8] p-4">
          <div className="mx-auto flex max-w-3xl items-center gap-2">
            <button
              type="button"
              onClick={toggleVoiceInput}
              className={`rounded-lg border p-2.5 transition-colors shrink-0 ${
                voiceListening
                  ? 'border-[#135D47] bg-[#E8F3EE] text-[#135D47]'
                  : 'border-[#D9E0DA] bg-white text-[#4B5C57] hover:border-[#135D47] hover:text-[#135D47]'
              }`}
              aria-label={voiceListening ? 'Stop voice input' : 'Start voice input'}
              title="Voice ordering (English or Hinglish)"
            >
              {voiceListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                pendingPreview
                  ? 'Reply "yes" to confirm, or ask to swap/change items...'
                  : 'Ask Genie in English or Hinglish (e.g., spicy veg under ₹300 in 30 min)...'
              }
              className="flex-1 rounded-lg border border-[#D9E0DA] bg-white px-4 py-2.5 text-sm text-[#0F1F1B] placeholder:text-[#6B7B75] focus:border-[#135D47] focus:outline-none"
              disabled={isStreaming}
            />
            <button
              type="submit"
              disabled={isStreaming || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#135D47] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0D4534] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" />
              Send
            </button>
          </div>
          <div className="mx-auto mt-2 flex max-w-3xl items-center justify-between text-[11px] text-[#6B7B75]">
            <span>
              {messages.length > 0
                ? 'Multi-turn ready: "make it two", "swap for something less spicy", "haan kar do"'
                : 'Genie always previews your cart and waits for "yes" before placing.'}
            </span>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setPendingPreview(null);
                }}
                className="font-semibold text-[#135D47] hover:underline"
              >
                New chat
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Live Sticky Cart Rail */}
      <div className="lg:sticky lg:top-20">
        <CartPanel
          cart={cart}
          budget={user?.profile.budget ?? 500}
          pendingPreview={pendingPreview}
          busy={cartBusy}
          onUpdateQty={onUpdateCartQty}
          onClear={onClearCart}
          onPreview={onPreviewOrder}
          onConfirmOrder={onConfirmOrder}
        />
      </div>
    </div>
  );
}
