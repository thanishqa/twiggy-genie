import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { apiFetch } from '../api';
import { ALLERGENS, CITIES, City, Diet, PublicUser } from '../types';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: PublicUser | null;
  onAuthenticated: (token: string, user: PublicUser) => void;
  onProfileUpdated: (user: PublicUser) => void;
  onLogout: () => void;
}

export function AuthModal({
  isOpen,
  onClose,
  user,
  onAuthenticated,
  onProfileUpdated,
  onLogout,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState(user?.profile.name ?? '');
  const [address, setAddress] = useState(user?.profile.address ?? '');
  const [city, setCity] = useState<City>(user?.profile.city ?? 'Bengaluru');
  const [diet, setDiet] = useState<Diet>(user?.profile.diet ?? 'veg');
  const [allergens, setAllergens] = useState<string[]>(user?.profile.allergens ?? []);
  const [budget, setBudget] = useState<number>(user?.profile.budget ?? 500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSavedNotice(false);
    if (user) {
      setName(user.profile.name);
      setAddress(user.profile.address);
      setCity(user.profile.city);
      setDiet(user.profile.diet);
      setAllergens(user.profile.allergens);
      setBudget(user.profile.budget);
    }
  }, [isOpen, user]);

  if (!isOpen) return null;

  const toggleAllergen = (id: string) => {
    setAllergens((prev) =>
      prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]
    );
  };

  const handleAuthSubmit = async (e: FormEvent) => {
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
        onClose();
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
        onClose();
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
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start demo session.');
    } finally {
      setLoading(false);
    }
  };

  const handleProfileSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedNotice(false);
    setLoading(true);
    try {
      const res = await apiFetch<{ user: PublicUser }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          name,
          address,
          city,
          diet,
          allergens,
          budget: Number(budget) || 500,
        }),
      });
      onProfileUpdated(res.user);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={user ? 'Dietary profile and account' : 'Sign in to Twiggy Genie'}
    >
      <div className="w-full max-w-lg rounded-2xl border border-[#D9E0DA] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#D9E0DA] pb-4">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0F1F1B]">
              {user ? 'Your Profile & Guardrails' : mode === 'login' ? 'Sign in to Twiggy Genie' : 'Create your account'}
            </h2>
            <p className="mt-1 text-sm text-[#4B5C57]">
              {user
                ? 'Genie and the MCP server enforce these rules in code on every order.'
                : 'Your diet, allergens, city, and budget follow you across chat and MCP clients.'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-[#4B5C57] hover:bg-[#E9EDE9] hover:text-[#0F1F1B]"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-[#9F1239]">
            {error}
          </div>
        )}
        {savedNotice && (
          <div className="mt-4 rounded-lg border border-[#C5DFD5] bg-[#E8F3EE] px-3 py-2 text-sm text-[#135D47]">
            Profile updated. Guardrails are active immediately.
          </div>
        )}

        {user ? (
          <form onSubmit={handleProfileSave} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-[#4B5C57]">Full name</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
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

            <label className="block">
              <span className="text-xs font-medium text-[#4B5C57]">Delivery address</span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 text-sm text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
                required
              />
            </label>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="text-xs font-medium text-[#4B5C57]">Dietary rule</span>
                <select
                  value={diet}
                  onChange={(e) => setDiet(e.target.value as Diet)}
                  className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-3 py-2 text-sm text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
                >
                  <option value="veg">Vegetarian</option>
                  <option value="jain">Jain (strict veg, Jain-friendly)</option>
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
              <span className="text-xs font-medium text-[#4B5C57]">Allergens to strictly block</span>
              <div className="mt-2 flex flex-wrap gap-2">
                {ALLERGENS.map((a) => {
                  const active = allergens.includes(a.id);
                  return (
                    <button
                      type="button"
                      key={a.id}
                      onClick={() => toggleAllergen(a.id)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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

            <div className="flex items-center justify-between border-t border-[#D9E0DA] pt-4">
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  onClose();
                }}
                className="text-sm font-medium text-[#9F1239] hover:underline"
              >
                Sign out
              </button>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg px-4 py-2 text-sm font-medium text-[#4B5C57] hover:bg-[#E9EDE9]"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="rounded-lg bg-[#135D47] px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#0D4534] disabled:opacity-60"
                >
                  {loading ? 'Saving...' : 'Save profile'}
                </button>
              </div>
            </div>
          </form>
        ) : (
          <div className="mt-5">
            <div className="flex items-center gap-1 rounded-lg bg-[#E9EDE9] p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${
                  mode === 'login' ? 'bg-white text-[#0F1F1B] shadow-sm' : 'text-[#4B5C57]'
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
                className={`flex-1 rounded-md py-1.5 text-sm font-medium transition-colors ${
                  mode === 'signup' ? 'bg-white text-[#0F1F1B] shadow-sm' : 'text-[#4B5C57]'
                }`}
              >
                Create account
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="mt-4 space-y-3">
              {mode === 'signup' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-xs font-medium text-[#4B5C57]">Full name</span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Aarav Sharma"
                      className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 text-sm focus:border-[#135D47] focus:outline-none"
                      required
                    />
                  </label>
                  <label className="block">
                    <span className="text-xs font-medium text-[#4B5C57]">City</span>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value as City)}
                      className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-3 py-2 text-sm focus:border-[#135D47] focus:outline-none"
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
                  className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 text-sm focus:border-[#135D47] focus:outline-none"
                  required
                />
              </label>

              <label className="block">
                <span className="text-xs font-medium text-[#4B5C57]">Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 6 characters"
                  className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 text-sm focus:border-[#135D47] focus:outline-none"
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
                      className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 text-sm focus:border-[#135D47] focus:outline-none"
                      required
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-xs font-medium text-[#4B5C57]">Diet</span>
                      <select
                        value={diet}
                        onChange={(e) => setDiet(e.target.value as Diet)}
                        className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-3 py-2 text-sm focus:border-[#135D47] focus:outline-none"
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
                        value={budget}
                        onChange={(e) => setBudget(Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 font-mono text-sm tabular-nums focus:border-[#135D47] focus:outline-none"
                      />
                    </label>
                  </div>

                  <div>
                    <span className="text-xs font-medium text-[#4B5C57]">Allergens</span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {ALLERGENS.map((a) => {
                        const active = allergens.includes(a.id);
                        return (
                          <button
                            type="button"
                            key={a.id}
                            onClick={() => toggleAllergen(a.id)}
                            className={`rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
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
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-[#135D47] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0D4534] disabled:opacity-60"
              >
                {loading
                  ? 'Working...'
                  : mode === 'login'
                  ? 'Sign in'
                  : 'Create account & continue'}
              </button>
            </form>

            <div className="mt-4 border-t border-[#D9E0DA] pt-4">
              <button
                type="button"
                onClick={handleDemoLogin}
                disabled={loading}
                className="w-full rounded-lg border border-[#D9E0DA] bg-[#F1F3F1] py-2.5 text-sm font-medium text-[#0F1F1B] transition-colors hover:bg-[#E6EBE7]"
              >
                Continue as Priya (Veg · No Peanuts · Bengaluru)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
