import { useState, type FormEvent } from 'react';
import { ShieldCheck, Sparkles, UtensilsCrossed } from 'lucide-react';
import { apiFetch } from '../api';
import { ALLERGENS, CITIES, CUISINE_IMAGES, City, Diet, PublicUser } from '../types';

interface LoginPageProps {
  onAuthenticated: (token: string, user: PublicUser) => void;
}

export function LoginPage({ onAuthenticated }: LoginPageProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState<City>('Bengaluru');
  const [diet, setDiet] = useState<Diet>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState<number>(500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (id: string) => {
    setAllergens((prev) =>
      prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        onAuthenticated(res.token, res.user);
      } else {
        const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({
            email,
            password,
            name,
            address,
            city,
            diet,
            allergens,
            budget: Number(budget) || 500,
          }),
        });
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: PublicUser }>('/api/auth/demo', {
        method: 'POST',
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start demo session.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F1F3F1] text-[#0F1F1B] flex flex-col">
      <header className="border-b border-[#D9E0DA] bg-[#F1F3F1]/95">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between px-6">
          <span className="font-display text-xl font-semibold tracking-tight text-[#0F1F1B]">
            Twiggy Genie
          </span>
          <span className="text-xs font-medium text-[#4B5C57]">
            120 kitchens · 6 Indian cities
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1280px] flex-1 items-center px-6 py-10">
        <div className="grid w-full grid-cols-1 items-center gap-12 lg:grid-cols-[1.05fr_460px]">
          {/* Left Editorial Showcase */}
          <div className="space-y-8">
            <div className="space-y-4">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#135D47]">
                Dining concierge for India
              </p>
              <h1 className="font-display text-4xl font-semibold leading-[1.1] tracking-tight text-[#0F1F1B] sm:text-5xl">
                Order what you crave, with your safety rules enforced automatically.
              </h1>
              <p className="max-w-xl text-sm leading-relaxed text-[#4B5C57]">
                Sign in or create your own profile to set your city, diet, allergies, and default budget. You can change them anytime while chatting with Genie.
              </p>
            </div>

            <div className="grid max-w-xl grid-cols-3 gap-3">
              <div className="col-span-2 aspect-[16/9] overflow-hidden rounded-2xl bg-[#182824]">
                <img
                  src={CUISINE_IMAGES.seafood}
                  alt="Coastal fish curry, grilled prawns, and appam"
                  className="h-full w-full object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
              <div className="aspect-[8/9] overflow-hidden rounded-2xl bg-[#182824]">
                <img
                  src={CUISINE_IMAGES.biryani}
                  alt="Spiced Hyderabadi biryani bowl"
                  className="h-full w-full object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>

            <div className="grid max-w-xl grid-cols-1 gap-4 border-t border-[#D9E0DA] pt-6 sm:grid-cols-3">
              <div className="space-y-1">
                <ShieldCheck className="h-4 w-4 text-[#135D47]" />
                <p className="text-xs font-semibold text-[#0F1F1B]">Allergy guardrails</p>
                <p className="text-xs text-[#6B7B75]">
                  Blocked in server code before anything hits your bag.
                </p>
              </div>
              <div className="space-y-1">
                <UtensilsCrossed className="h-4 w-4 text-[#135D47]" />
                <p className="text-xs font-semibold text-[#0F1F1B]">Your preferences</p>
                <p className="text-xs text-[#6B7B75]">
                  Switch city, diet, allergens, or budget whenever you want.
                </p>
              </div>
              <div className="space-y-1">
                <Sparkles className="h-4 w-4 text-[#135D47]" />
                <p className="text-xs font-semibold text-[#0F1F1B]">Always confirmed</p>
                <p className="text-xs text-[#6B7B75]">
                  Every order waits for your explicit confirmation first.
                </p>
              </div>
            </div>
          </div>

          {/* Right Auth Card */}
          <section className="rounded-2xl border border-[#D9E0DA] bg-white p-6 shadow-sm sm:p-7">
            <div className="space-y-1">
              <h2 className="font-display text-2xl font-semibold text-[#0F1F1B]">
                {mode === 'login' ? 'Welcome back' : 'Create your account'}
              </h2>
              <p className="text-xs text-[#6B7B75]">
                {mode === 'login'
                  ? 'Sign in with your account or try the sample demo profile below.'
                  : 'Pick your city, diet, allergens, and budget to personalize Genie.'}
              </p>
            </div>

            <div className="mt-5 flex items-center gap-1 rounded-lg bg-[#E9EDE9] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`flex-1 rounded-md py-2 text-xs font-semibold transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-[#0F1F1B] shadow-sm'
                    : 'text-[#4B5C57] hover:text-[#0F1F1B]'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError(null);
                }}
                className={`flex-1 rounded-md py-2 text-xs font-semibold transition-colors ${
                  mode === 'signup'
                    ? 'bg-white text-[#0F1F1B] shadow-sm'
                    : 'text-[#4B5C57] hover:text-[#0F1F1B]'
                }`}
              >
                Create account
              </button>
            </div>

            {error && (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-[#9F1239]">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
              {mode === 'signup' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-xs font-medium text-[#4B5C57]">Full name</span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your name"
                      className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 text-sm text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
                      required
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-[#4B5C57]">City</span>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value as City)}
                      className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-3 py-2 text-sm text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}

              <label className="block">
                <span className="text-xs font-medium text-[#4B5C57]">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 text-sm text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
                  required
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-[#4B5C57]">Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'At least 6 characters' : 'Enter your password'}
                  className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 text-sm text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
                  required
                />
              </label>

              {mode === 'signup' && (
                <>
                  <label className="block">
                    <span className="text-xs font-medium text-[#4B5C57]">Delivery address</span>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="12 MG Road"
                      className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 text-sm text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
                      required
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-xs font-medium text-[#4B5C57]">Dietary rule</span>
                      <select
                        value={diet}
                        onChange={(e) => setDiet(e.target.value as Diet)}
                        className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-3 py-2 text-sm text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
                      >
                        <option value="veg">Vegetarian</option>
                        <option value="jain">Jain</option>
                        <option value="eggetarian">Eggetarian</option>
                        <option value="nonveg">Non-veg</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-xs font-medium text-[#4B5C57]">Default budget (₹)</span>
                      <input
                        type="number"
                        min={50}
                        max={20000}
                        value={budget}
                        onChange={(e) => setBudget(Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 font-mono text-sm tabular-nums text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
                      />
                    </label>
                  </div>

                  <div>
                    <span className="text-xs font-medium text-[#4B5C57]">
                      Allergens to block (optional)
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {ALLERGENS.map((a) => {
                        const active = allergens.includes(a.id);
                        return (
                          <button
                            type="button"
                            key={a.id}
                            onClick={() => toggleAllergen(a.id)}
                            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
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
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-[#135D47] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0D4534] disabled:opacity-60"
              >
                {loading
                  ? 'Please wait...'
                  : mode === 'login'
                  ? 'Sign in'
                  : 'Create account & start ordering'}
              </button>
            </form>

            <div className="mt-5 border-t border-[#E8ECE8] pt-4 space-y-2">
              <p className="text-center text-[11px] text-[#6B7B75]">
                Want to explore quickly without signing up?
              </p>
              <button
                type="button"
                onClick={handleDemoLogin}
                disabled={loading}
                className="w-full rounded-lg border border-[#D9E0DA] bg-[#F8FAF8] py-2.5 text-xs font-semibold text-[#0F1F1B] transition-colors hover:bg-[#E9EDE9] disabled:opacity-60"
              >
                Try demo as Priya (Veg · No Peanuts · Bengaluru)
              </button>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
