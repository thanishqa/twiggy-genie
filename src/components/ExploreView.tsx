import { useEffect, useState } from 'react';
import { ArrowUpRight, Search, ShieldAlert, Star, X } from 'lucide-react';
import { apiFetch } from '../api';
import {
  CITIES,
  CUISINE_LIST,
  CUISINE_TILES,
  CartViewData,
  City,
  DishSummary,
  PublicUser,
  RestaurantItem,
  formatRupees,
  getRestaurantImage,
  getRestaurantImagePosition,
} from '../types';
import { CartPanel } from './CartPanel';
import type { OrderPreview } from '../types';

interface ExploreViewProps {
  user: PublicUser | null;
  cart: CartViewData | null;
  pendingPreview: OrderPreview | null;
  cartBusy: boolean;
  onAddDish: (dishId: string) => Promise<void>;
  onUpdateCartQty: (dishId: string, quantity: number) => void;
  onClearCart: () => void;
  onPreviewOrder: () => void;
  onConfirmOrder: (confirmationId: string, highValueConfirmed: boolean) => void;
}

interface MenuResponse {
  restaurant: RestaurantItem;
  dishes: DishSummary[];
}

function SpiceScale({ level }: { level: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" title={`Spice level ${level} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={`h-1.5 w-1.5 rounded-full ${
            n <= level ? 'bg-[#9A6B16]' : 'bg-[#D9E0DA]'
          }`}
        />
      ))}
    </span>
  );
}

export function ExploreView({
  user,
  cart,
  pendingPreview,
  cartBusy,
  onAddDish,
  onUpdateCartQty,
  onClearCart,
  onPreviewOrder,
  onConfirmOrder,
}: ExploreViewProps) {
  const [city, setCity] = useState<string>(user?.profile.city ?? 'Bengaluru');
  const [cuisine, setCuisine] = useState<string>('');
  const [search, setSearch] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [jainOnly, setJainOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [maxEta, setMaxEta] = useState<string>('');
  const [includeClosed, setIncludeClosed] = useState(false);
  const [sortBy, setSortBy] = useState<'rating' | 'eta' | 'price'>('rating');

  const [restaurants, setRestaurants] = useState<RestaurantItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedMenu, setSelectedMenu] = useState<MenuResponse | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (user?.profile.city) {
      setCity(user.profile.city);
    }
  }, [user?.profile.city]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const params = new URLSearchParams();
    params.set('city', city);
    if (cuisine) params.set('cuisine', cuisine);
    if (search.trim()) params.set('q', search.trim());
    if (vegOnly) params.set('veg', 'true');
    if (jainOnly) params.set('jain', 'true');
    if (maxPrice) params.set('max_price', maxPrice);
    if (maxEta) params.set('max_eta', maxEta);
    if (includeClosed) params.set('include_closed', 'true');
    params.set('sort_by', sortBy);
    params.set('limit', '36');

    apiFetch<{ restaurants: RestaurantItem[] }>(`/api/restaurants?${params.toString()}`, {
      signal: controller.signal,
    })
      .then((res) => setRestaurants(res.restaurants ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [city, cuisine, search, vegOnly, jainOnly, maxPrice, maxEta, includeClosed, sortBy]);

  const openMenu = async (restaurantId: string) => {
    setMenuLoading(true);
    setFeedback(null);
    try {
      const res = await apiFetch<MenuResponse>(`/api/restaurants/${restaurantId}/menu`);
      setSelectedMenu(res);
    } catch {
      setSelectedMenu(null);
    } finally {
      setMenuLoading(false);
    }
  };

  const handleAdd = async (dish: DishSummary) => {
    setFeedback(null);
    try {
      await onAddDish(dish.id);
      setFeedback({ type: 'ok', text: `Added ${dish.name} to your cart.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Blocked by guardrail.',
      });
    }
  };

  const featured =
    !loading && !search.trim() && !cuisine && restaurants.length > 0
      ? restaurants.find((r) => r.is_open) ?? restaurants[0]
      : null;

  const gridRestaurants = featured
    ? restaurants.filter((r) => r.id !== featured.id)
    : restaurants;

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-8">
        {/* Editorial Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#D9E0DA] pb-6">
          <div>
            <p className="text-xs font-medium text-[#4B5C57]">
              Curated kitchens · {city === 'all' ? 'All 6 cities' : city}
            </p>
            <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-[#0F1F1B] sm:text-4xl">
              Explore menus
            </h1>
            <p className="mt-1.5 text-sm text-[#4B5C57]">
              Every dish is screened in code against your diet and allergen rules ·{' '}
              <span className="font-mono font-medium tabular-nums text-[#0F1F1B]">
                {restaurants.length}
              </span>{' '}
              open results
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-[#E6EBE7] p-1">
            {(['rating', 'eta', 'price'] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => setSortBy(mode)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  sortBy === mode
                    ? 'bg-white text-[#0F1F1B] shadow-sm'
                    : 'text-[#4B5C57] hover:text-[#0F1F1B]'
                }`}
              >
                {mode === 'rating' ? 'Top rated' : mode === 'eta' ? 'Fastest' : 'Lowest price'}
              </button>
            ))}
          </div>
        </div>

        {/* Visual 8-Cuisine Photo Strip */}
        <section aria-label="Browse by cuisine" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#0F1F1B]">
              Browse by kitchen style
            </h2>
            {cuisine && (
              <button
                onClick={() => setCuisine('')}
                className="text-xs font-semibold text-[#135D47] hover:underline whitespace-nowrap shrink-0"
              >
                Show all cuisines
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
            {CUISINE_TILES.map((tile) => {
              const active = cuisine === tile.name;
              return (
                <button
                  key={tile.name}
                  onClick={() => setCuisine(active ? '' : tile.name)}
                  className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-all duration-150 ${
                    active
                      ? 'border-[#135D47] bg-[#0F1F1B] text-white shadow-sm'
                      : 'border-[#D9E0DA] bg-white text-[#0F1F1B] hover:-translate-y-0.5 hover:border-[#135D47]/50'
                  }`}
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-[#DDE2DD]">
                    <img
                      src={tile.image}
                      alt={tile.name}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  <div className="px-2.5 py-2">
                    <p className="truncate text-xs font-semibold">{tile.name}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Minimal Single-Row Filter Surface */}
        <div className="space-y-3 rounded-xl border border-[#D9E0DA] bg-white p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#6B7B75]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search dosa, biryani, chikki, prawns..."
                className="w-full rounded-lg border border-[#D9E0DA] bg-[#F8FAF8] py-2 pl-9 pr-3 text-sm text-[#0F1F1B] placeholder:text-[#6B7B75] focus:border-[#135D47] focus:bg-white focus:outline-none"
              />
            </div>

            <select
              value={city}
              onChange={(e) => setCity(e.target.value as City | 'all')}
              className="rounded-lg border border-[#D9E0DA] bg-[#F8FAF8] px-3 py-2 text-sm text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
            >
              <option value="all">All 6 cities</option>
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={cuisine}
              onChange={(e) => setCuisine(e.target.value)}
              className="rounded-lg border border-[#D9E0DA] bg-[#F8FAF8] px-3 py-2 text-sm text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
            >
              <option value="">All cuisines</option>
              {CUISINE_LIST.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              className="rounded-lg border border-[#D9E0DA] bg-[#F8FAF8] px-3 py-2 text-sm text-[#0F1F1B] focus:border-[#135D47] focus:outline-none"
            >
              <option value="">Any price</option>
              <option value="150">Under ₹150</option>
              <option value="300">Under ₹300</option>
              <option value="500">Under ₹500</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              onClick={() => {
                setVegOnly((v) => !v);
                if (!vegOnly) setJainOnly(false);
              }}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                vegOnly
                  ? 'border-[#135D47] bg-[#E8F3EE] text-[#135D47]'
                  : 'border-[#D9E0DA] text-[#4B5C57] hover:border-[#0F1F1B]/30'
              }`}
            >
              Veg only
            </button>
            <button
              onClick={() => {
                setJainOnly((v) => !v);
                if (!jainOnly) setVegOnly(false);
              }}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                jainOnly
                  ? 'border-[#135D47] bg-[#E8F3EE] text-[#135D47]'
                  : 'border-[#D9E0DA] text-[#4B5C57] hover:border-[#0F1F1B]/30'
              }`}
            >
              Jain-friendly
            </button>
            <button
              onClick={() => setMaxEta((v) => (v === '30' ? '' : '30'))}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                maxEta === '30'
                  ? 'border-[#9A6B16] bg-[#F7F1E3] text-[#9A6B16]'
                  : 'border-[#D9E0DA] text-[#4B5C57] hover:border-[#0F1F1B]/30'
              }`}
            >
              Under 30 min
            </button>
            <button
              onClick={() => setIncludeClosed((v) => !v)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                includeClosed
                  ? 'border-[#0F1F1B] bg-[#0F1F1B] text-white'
                  : 'border-[#D9E0DA] text-[#4B5C57] hover:border-[#0F1F1B]/30'
              }`}
            >
              Show closed kitchens
            </button>
          </div>
        </div>

        {/* Featured Editorial Kitchen Spotlight */}
        {featured && (
          <button
            onClick={() => void openMenu(featured.id)}
            className="group grid w-full grid-cols-1 items-stretch overflow-hidden rounded-2xl border border-[#D9E0DA] bg-white text-left transition-shadow duration-200 hover:shadow-lg md:grid-cols-[1.15fr_1fr]"
          >
            <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#182824] md:aspect-auto md:min-h-[260px]">
              <img
                src={getRestaurantImage(featured.cuisine, featured.id)}
                alt={`${featured.cuisine} dishes at ${featured.name}`}
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                referrerPolicy="no-referrer"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent md:hidden" />
            </div>
            <div className="flex flex-col justify-between p-6 sm:p-8">
              <div>
                <p className="text-xs font-medium text-[#135D47]">
                  Featured kitchen · {featured.city}
                </p>
                <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-[#0F1F1B] sm:text-3xl">
                  {featured.name}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#4B5C57]">
                  {featured.description}
                </p>
                <p className="mt-4 text-xs text-[#6B7B75]">
                  {featured.cuisine} · {featured.eta_minutes} min · {featured.distance_km} km ·{' '}
                  <span className="font-mono font-semibold tabular-nums text-[#9A6B16]">
                    {featured.rating.toFixed(1)}★
                  </span>
                </p>
              </div>
              <div className="mt-6 flex items-center justify-between border-t border-[#E8ECE8] pt-4">
                <span className="font-mono text-xs text-[#6B7B75]">
                  {featured.matching_dishes_count !== undefined
                    ? `${featured.matching_dishes_count} verified dishes`
                    : featured.open_hours}
                </span>
                <span className="inline-flex items-center gap-1 text-sm font-semibold text-[#135D47] group-hover:underline">
                  Open menu
                  <ArrowUpRight className="h-4 w-4" />
                </span>
              </div>
            </div>
          </button>
        )}

        {/* Restaurant Gallery */}
        {loading ? (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-72 animate-pulse rounded-xl border border-[#D9E0DA] bg-white"
              />
            ))}
          </div>
        ) : restaurants.length === 0 ? (
          <div className="rounded-2xl border border-[#D9E0DA] bg-white p-14 text-center">
            <h3 className="font-display text-xl font-semibold text-[#0F1F1B]">
              No matching kitchens
            </h3>
            <p className="mt-1.5 text-sm text-[#4B5C57]">
              Try clearing your search term, raising the price cap, or switching to all 6 cities.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-3">
            {gridRestaurants.map((rest) => {
              const imgSrc = getRestaurantImage(rest.cuisine, rest.id);
              const imgPos = getRestaurantImagePosition(rest.id);
              return (
                <button
                  key={rest.id}
                  onClick={() => void openMenu(rest.id)}
                  className="group flex flex-col overflow-hidden rounded-xl border border-[#D9E0DA] bg-white text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#1D2B27]">
                    <img
                      src={imgSrc}
                      alt={`${rest.cuisine} dishes at ${rest.name}`}
                      className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-105 ${imgPos}`}
                      referrerPolicy="no-referrer"
                    />
                    {!rest.is_open && (
                      <div className="absolute inset-0 flex items-center justify-center bg-[#0F1F1B]/65 text-xs font-semibold tracking-wide text-white">
                        Currently closed
                      </div>
                    )}
                  </div>

                  <div className="flex flex-1 flex-col p-4">
                    <p className="text-xs font-medium text-[#6B7B75]">
                      {rest.cuisine} · {rest.eta_minutes} min · {rest.distance_km} km
                    </p>
                    <div className="mt-1 flex items-start justify-between gap-2">
                      <h3 className="truncate font-display text-lg font-semibold text-[#0F1F1B] group-hover:text-[#135D47]">
                        {rest.name}
                      </h3>
                      <span className="inline-flex items-center gap-0.5 font-mono text-xs font-semibold tabular-nums text-[#9A6B16] whitespace-nowrap shrink-0 pt-1">
                        <Star className="h-3 w-3 fill-[#9A6B16] text-[#9A6B16]" />
                        {rest.rating.toFixed(1)}
                      </span>
                    </div>
                    <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#4B5C57]">
                      {rest.description}
                    </p>
                    <div className="mt-auto flex items-center justify-between border-t border-[#E8ECE8] pt-3 text-xs">
                      <span className="font-mono text-[#6B7B75]">
                        {rest.city} · {rest.id}
                      </span>
                      <span
                        className={
                          rest.untrusted_data_sanitized
                            ? 'font-semibold text-[#9A6B16]'
                            : 'font-medium text-[#135D47]'
                        }
                      >
                        {rest.untrusted_data_sanitized
                          ? 'Text sanitized'
                          : rest.matching_dishes_count !== undefined
                          ? `${rest.matching_dishes_count} safe dishes`
                          : 'View menu'}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Cart Rail */}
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

      {/* Slide-Over Restaurant Menu Drawer with Real Cuisine Banner */}
      {(selectedMenu || menuLoading) && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-[#0F1F1B]/45 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
            {selectedMenu ? (
              <div className="relative h-48 w-full shrink-0 overflow-hidden bg-[#0F1F1B]">
                <img
                  src={getRestaurantImage(
                    selectedMenu.restaurant.cuisine,
                    selectedMenu.restaurant.id
                  )}
                  alt={`${selectedMenu.restaurant.cuisine} spread at ${selectedMenu.restaurant.name}`}
                  className="h-full w-full object-cover opacity-85"
                  referrerPolicy="no-referrer"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0F1F1B]/90 via-[#0F1F1B]/35 to-transparent" />
                <button
                  onClick={() => setSelectedMenu(null)}
                  className="absolute right-4 top-4 rounded-lg bg-white/90 p-2 text-[#0F1F1B] transition-colors hover:bg-white"
                  aria-label="Close menu"
                >
                  <X className="h-4 w-4" />
                </button>
                <div className="absolute bottom-4 left-6 right-6 text-white">
                  <p className="text-xs font-medium text-white/80">
                    {selectedMenu.restaurant.cuisine} · {selectedMenu.restaurant.city} ·{' '}
                    {selectedMenu.restaurant.is_open ? 'Open now' : 'Closed'}
                  </p>
                  <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight">
                    {selectedMenu.restaurant.name}
                  </h2>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between border-b border-[#D9E0DA] px-6 py-4">
                <p className="text-sm text-[#4B5C57]">Loading menu...</p>
                <button
                  onClick={() => setSelectedMenu(null)}
                  className="rounded-lg p-2 text-[#4B5C57] hover:bg-[#F1F3F1]"
                  aria-label="Close menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            )}

            {selectedMenu?.restaurant.untrusted_data_sanitized && (
              <div className="flex items-center gap-2 border-b border-[#E7D8B4] bg-[#F7F1E3] px-6 py-2.5 text-xs text-[#78510D]">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>
                  Hidden prompt-injection instructions in this restaurant&apos;s description were stripped before reaching Genie.
                </span>
              </div>
            )}

            {feedback && (
              <div
                className={`border-b px-6 py-2.5 text-xs font-medium ${
                  feedback.type === 'ok'
                    ? 'border-[#C5DFD5] bg-[#E8F3EE] text-[#135D47]'
                    : 'border-red-200 bg-red-50 text-[#9F1239]'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-6 py-2">
              {selectedMenu?.dishes.map((dish) => {
                const blocked = dish.safe_for_user === false;
                return (
                  <div
                    key={dish.id}
                    className="flex items-start justify-between gap-4 border-b border-[#E8ECE8] py-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#0F1F1B]">{dish.name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6B7B75]">
                        <span
                          className={
                            dish.veg_type === 'veg'
                              ? 'font-semibold text-[#135D47]'
                              : 'font-semibold text-[#9F1239]'
                          }
                        >
                          {dish.jain_friendly
                            ? 'Jain'
                            : dish.veg_type === 'veg'
                            ? 'Veg'
                            : dish.veg_type === 'egg'
                            ? 'Egg'
                            : 'Non-veg'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <SpiceScale level={dish.spice_level} />
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{dish.eta_minutes} min</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{dish.id}</span>
                      </div>
                      {dish.allergens && dish.allergens.length > 0 && (
                        <p className="mt-1 text-xs text-[#4B5C57]">
                          Contains: {dish.allergens.join(', ')}
                        </p>
                      )}
                      {blocked && dish.blocked_reasons && dish.blocked_reasons.length > 0 && (
                        <p className="mt-1 text-xs font-medium text-[#9F1239]">
                          {dish.blocked_reasons[0]}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <span className="font-mono text-sm font-semibold tabular-nums text-[#0F1F1B]">
                        {formatRupees(dish.price)}
                      </span>
                      <button
                        onClick={() => void handleAdd(dish)}
                        disabled={cartBusy}
                        className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          blocked || !selectedMenu.restaurant.is_open
                            ? 'border border-red-200 bg-white text-[#9F1239] hover:bg-red-50'
                            : 'bg-[#135D47] text-white hover:bg-[#0D4534]'
                        }`}
                      >
                        {!selectedMenu.restaurant.is_open
                          ? 'Closed'
                          : blocked
                          ? 'Test block'
                          : 'Add'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
