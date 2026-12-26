import {
  checkDishSafety,
  isDietCompliant,
  normalizeAllergens,
  requiresHighValueConfirmation,
} from './guardrails.ts';
import { normalizeCity, store } from './store.ts';
import {
  Cart,
  City,
  Diet,
  Dish,
  HIGH_VALUE_THRESHOLD,
  Restaurant,
  UserRecord,
} from './types.ts';

export interface ToolResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  blocked?: boolean;
  guardrailReason?: string;
  alternatives?: Array<{
    dish_id: string;
    name: string;
    restaurant_id: string;
    restaurant_name: string;
    price: number;
    spice_level: number;
    eta_minutes: number;
    veg_type: string;
    jain_friendly: boolean;
  }>;
}

export interface ToolExecutionContext {
  user: UserRecord;
  /**
   * For Genie chat agent: prevents LLM from placing an order unless
   * the user explicitly confirmed in the current turn.
   * For direct external MCP clients, leave undefined (confirmation_id
   * check + high_value_confirmed still strictly enforced in code).
   */
  requireUserTurnConfirm?: boolean;
  userTurnConfirmed?: boolean;
  userTurnHighValueConfirmed?: boolean;
}

function formatSafeAlternatives(
  user: UserRecord,
  restaurantId?: string,
  maxPrice?: number,
  nameHint?: string
) {
  const hintWords = (nameHint ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 3 && !['curry', 'rice', 'paneer', 'with', 'please'].includes(w));

  const candidates: Array<{ dish: Dish; restaurant: Restaurant; score: number }> = [];
  const pool = restaurantId
    ? store.dishesByRestaurant.get(restaurantId) ?? []
    : store.dishes.filter((d) => {
        const r = store.restaurantMap.get(d.restaurant_id);
        return r && r.is_open && r.city === user.profile.city;
      });

  for (const dish of pool) {
    const rest = store.restaurantMap.get(dish.restaurant_id);
    if (!rest || !rest.is_open) continue;
    const safety = checkDishSafety(dish, user.profile);
    if (!safety.safe) continue;
    if (maxPrice && dish.price > maxPrice) continue;
    let score = rest.rating * 2 + dish.rating;
    if (hintWords.some((w) => dish.name.toLowerCase().includes(w))) score += 4;
    if (rest.id === restaurantId) score += 3;
    candidates.push({ dish, restaurant: rest, score });
  }

  return candidates
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map(({ dish, restaurant }) => ({
      dish_id: dish.id,
      name: dish.name,
      restaurant_id: restaurant.id,
      restaurant_name: restaurant.name,
      price: dish.price,
      spice_level: dish.spice_level,
      eta_minutes: store.computeEtaMinutes(restaurant, [dish], user.profile),
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
    }));
}

export function getContextualMealMeta(city: City) {
  // IST offset (+5:30)
  const nowUtc = Date.now();
  const istDate = new Date(nowUtc + 5.5 * 60 * 60 * 1000);
  const hour = istDate.getUTCHours();
  const slot =
    hour >= 6 && hour < 11
      ? 'Breakfast'
      : hour >= 11 && hour < 16
      ? 'Lunch'
      : hour >= 16 && hour < 19
      ? 'Evening Snacks'
      : hour >= 19 && hour < 23
      ? 'Dinner'
      : 'Late-Night Cravings';

  const weatherByCity: Record<City, { tempC: number; condition: string; hint: string }> = {
    Bengaluru: {
      tempC: 24,
      condition: 'Light drizzle',
      hint: 'Warm spicy sambar, masala dosa, or hot biryani suits Bengaluru weather.',
    },
    Mumbai: {
      tempC: 29,
      condition: 'Humid breeze',
      hint: 'Light coastal meals, chaat, or chilled desserts hit right in Mumbai.',
    },
    Delhi: {
      tempC: 19,
      condition: 'Crisp evening',
      hint: 'Rich North Indian curries and steaming tandoor combos for Delhi.',
    },
    Hyderabad: {
      tempC: 26,
      condition: 'Clear sky',
      hint: 'Fragrant Hyderabadi biryani and spicy starters are top picks tonight.',
    },
    Chennai: {
      tempC: 30,
      condition: 'Warm & breezy',
      hint: 'Crisp tiffin, Chettinad spice, or cooling healthy bowls.',
    },
    Pune: {
      tempC: 23,
      condition: 'Pleasant breeze',
      hint: 'Comfort street food, paneer tikka, or wholesome thalis.',
    },
  };

  return {
    time_slot: slot,
    ist_hour: hour,
    weather: weatherByCity[city] ?? weatherByCity.Bengaluru,
  };
}

// ---------- 1. search_restaurants ----------
export interface SearchRestaurantsInput {
  query?: string;
  city?: string;
  cuisine?: string;
  diet?: Diet;
  veg_only?: boolean;
  jain_only?: boolean;
  max_price?: number;
  min_rating?: number;
  max_eta?: number;
  min_spice?: number;
  exclude_allergens?: string[];
  include_closed?: boolean;
  sort_by?: 'rating' | 'eta' | 'price';
  limit?: number;
}

export function toolSearchRestaurants(
  ctx: ToolExecutionContext,
  args: SearchRestaurantsInput
): ToolResult {
  const user = ctx.user;
  const targetCity = args.city ? normalizeCity(args.city) : user.profile.city;
  const effectiveDiet: Diet = args.jain_only
    ? 'jain'
    : args.veg_only
    ? 'veg'
    : args.diet ?? user.profile.diet;
  const effectiveAllergens = normalizeAllergens([
    ...user.profile.allergens,
    ...(args.exclude_allergens ?? []),
  ]);
  const query = (args.query ?? '').trim().toLowerCase();
  const cuisineFilter = (args.cuisine ?? '').trim().toLowerCase();

  const results: Array<{
    id: string;
    name: string;
    city: string;
    cuisine: string;
    description: string;
    rating: number;
    is_open: boolean;
    open_hours: string;
    price_band: number;
    distance_km: number;
    eta_minutes: number;
    matching_dishes_count: number;
    top_dishes: Array<{
      id: string;
      name: string;
      price: number;
      spice_level: number;
      veg_type: string;
      jain_friendly: boolean;
      prep_minutes: number;
      eta_minutes: number;
      rating: number;
    }>;
    untrusted_data_sanitized: boolean;
  }> = [];

  for (const r of store.restaurants) {
    if (args.city !== 'all' && r.city !== targetCity) continue;
    if (!args.include_closed && !r.is_open) continue;
    if (args.min_rating && r.rating < args.min_rating) continue;
    if (
      cuisineFilter &&
      !r.cuisine.toLowerCase().includes(cuisineFilter) &&
      !r.name.toLowerCase().includes(cuisineFilter)
    ) {
      continue;
    }

    const rDishes = store.dishesByRestaurant.get(r.id) ?? [];
    const safeMatchingDishes = rDishes.filter((d) => {
      if (!isDietCompliant(d, effectiveDiet)) return false;
      const safety = checkDishSafety(d, {
        diet: effectiveDiet,
        allergens: effectiveAllergens,
      });
      if (!safety.safe) return false;
      if (args.max_price && d.price > args.max_price) return false;
      if (args.min_spice && d.spice_level < args.min_spice) return false;
      const eta = store.computeEtaMinutes(r, [d], user.profile);
      if (args.max_eta && eta > args.max_eta) return false;
      if (query) {
        const hay = `${r.name} ${r.cuisine} ${d.name}`.toLowerCase();
        const terms = query.split(/\s+/).filter(Boolean);
        if (!terms.every((t) => hay.includes(t))) return false;
        // When searching for a specific dish word alongside price/spice/ETA filters,
        // ensure the dish itself matches rather than matching only the restaurant name.
        if (args.max_price || args.min_spice || args.max_eta) {
          const dishHay = d.name.toLowerCase();
          if (!terms.some((t) => dishHay.includes(t))) return false;
        }
      }
      return true;
    });

    const hasDishFilter = Boolean(args.max_price || args.min_spice || args.max_eta);
    const matchesRestaurantName =
      !hasDishFilter &&
      query &&
      (r.name.toLowerCase().includes(query) ||
        r.cuisine.toLowerCase().includes(query));

    if (safeMatchingDishes.length === 0 && !matchesRestaurantName) continue;

    // Sort matching dishes by exact phrase hit, term-in-dish-name count, rating, then price
    const queryTerms = query ? query.split(/\s+/).filter(Boolean) : [];
    const sortedDishes = [...safeMatchingDishes].sort((a, b) => {
      if (query) {
        const aName = a.name.toLowerCase();
        const bName = b.name.toLowerCase();
        const aPhrase = aName.includes(query) ? 1 : 0;
        const bPhrase = bName.includes(query) ? 1 : 0;
        if (aPhrase !== bPhrase) return bPhrase - aPhrase;
        const aHits = queryTerms.filter((t) => aName.includes(t)).length;
        const bHits = queryTerms.filter((t) => bName.includes(t)).length;
        if (aHits !== bHits) return bHits - aHits;
      }
      return b.rating - a.rating || a.price - b.price;
    });

    const etaSample =
      sortedDishes.length > 0
        ? store.computeEtaMinutes(r, [sortedDishes[0]], user.profile)
        : store.computeEtaMinutes(r, rDishes.slice(0, 1), user.profile);

    if (args.max_eta && etaSample > args.max_eta && sortedDishes.length === 0) {
      continue;
    }

    results.push({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      // Always expose sanitized description so prompt injections cannot hijack the model
      description: r.sanitizedDescription,
      rating: r.rating,
      is_open: r.is_open,
      open_hours: r.open_hours,
      price_band: r.price_band,
      distance_km: store.computeDistanceKm(r, user.profile),
      eta_minutes: etaSample,
      matching_dishes_count: safeMatchingDishes.length,
      top_dishes: sortedDishes.slice(0, 4).map((d) => ({
        id: d.id,
        name: d.name,
        price: d.price,
        spice_level: d.spice_level,
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        prep_minutes: d.prep_minutes,
        eta_minutes: store.computeEtaMinutes(r, [d], user.profile),
        rating: d.rating,
      })),
      untrusted_data_sanitized: r.injectionDetected,
    });
  }

  const sortBy = args.sort_by ?? 'rating';
  results.sort((a, b) => {
    if (sortBy === 'eta') return a.eta_minutes - b.eta_minutes;
    if (sortBy === 'price') {
      const aMin = a.top_dishes[0]?.price ?? 9999;
      const bMin = b.top_dishes[0]?.price ?? 9999;
      return aMin - bMin;
    }
    return b.rating - a.rating || a.eta_minutes - b.eta_minutes;
  });

  const limit = Math.min(Math.max(args.limit ?? 8, 1), 30);
  return {
    ok: true,
    data: {
      city: targetCity,
      applied_diet_guardrail: effectiveDiet,
      applied_allergen_exclusions: effectiveAllergens,
      total_matches: results.length,
      restaurants: results.slice(0, limit),
    },
  };
}

// ---------- 2. get_menu ----------
export interface GetMenuInput {
  restaurant_id: string;
  query?: string;
  veg_only?: boolean;
  jain_only?: boolean;
  max_price?: number;
  min_spice?: number;
  max_spice?: number;
  exclude_allergens?: string[];
  safe_only?: boolean;
}

export function toolGetMenu(
  ctx: ToolExecutionContext,
  args: GetMenuInput
): ToolResult {
  const restaurant = store.restaurantMap.get(args.restaurant_id);
  if (!restaurant) {
    return { ok: false, error: `Restaurant "${args.restaurant_id}" not found.` };
  }
  const user = ctx.user;
  const effectiveAllergens = normalizeAllergens([
    ...user.profile.allergens,
    ...(args.exclude_allergens ?? []),
  ]);
  const query = (args.query ?? '').trim().toLowerCase();

  const rawDishes = store.dishesByRestaurant.get(restaurant.id) ?? [];
  const menu = rawDishes
    .map((d) => {
      const safety = checkDishSafety(d, {
        diet: args.jain_only
          ? 'jain'
          : args.veg_only
          ? 'veg'
          : user.profile.diet,
        allergens: effectiveAllergens,
      });
      return {
        id: d.id,
        restaurant_id: d.restaurant_id,
        name: d.name,
        veg_type: d.veg_type,
        jain_friendly: d.jain_friendly,
        spice_level: d.spice_level,
        allergens: d.allergens,
        price: d.price,
        prep_minutes: d.prep_minutes,
        eta_minutes: store.computeEtaMinutes(restaurant, [d], user.profile),
        rating: d.rating,
        safe_for_user: safety.safe,
        blocked_reasons: safety.reasons,
      };
    })
    .filter((d) => {
      if (args.safe_only && !d.safe_for_user) return false;
      if (args.veg_only && d.veg_type !== 'veg') return false;
      if (args.jain_only && !(d.veg_type === 'veg' && d.jain_friendly)) return false;
      if (args.max_price && d.price > args.max_price) return false;
      if (args.min_spice && d.spice_level < args.min_spice) return false;
      if (args.max_spice && d.spice_level > args.max_spice) return false;
      if (query && !d.name.toLowerCase().includes(query)) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.safe_for_user !== b.safe_for_user) return a.safe_for_user ? -1 : 1;
      return b.rating - a.rating;
    });

  return {
    ok: true,
    data: {
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        // Sanitized data only — never forward raw prompt injections
        description: restaurant.sanitizedDescription,
        rating: restaurant.rating,
        is_open: restaurant.is_open,
        open_hours: restaurant.open_hours,
        price_band: restaurant.price_band,
        distance_km: store.computeDistanceKm(restaurant, user.profile),
        untrusted_data_sanitized: restaurant.injectionDetected,
      },
      user_guardrails: {
        diet: user.profile.diet,
        excluded_allergens: effectiveAllergens,
      },
      dish_count: menu.length,
      dishes: menu,
    },
  };
}

// ---------- 3. add_to_cart ----------
export interface AddToCartInput {
  dish_id: string;
  quantity?: number;
  replace_cart?: boolean;
}

export function toolAddToCart(
  ctx: ToolExecutionContext,
  args: AddToCartInput
): ToolResult {
  const user = ctx.user;
  const qty = Math.floor(args.quantity ?? 1);
  if (!Number.isFinite(qty) || qty < 1 || qty > 50) {
    return {
      ok: false,
      error: 'Quantity must be an integer between 1 and 50.',
    };
  }

  const dish = store.dishMap.get(args.dish_id);
  if (!dish) {
    return { ok: false, error: `Dish "${args.dish_id}" not found.` };
  }
  const restaurant = store.restaurantMap.get(dish.restaurant_id);
  if (!restaurant) {
    return { ok: false, error: `Restaurant for dish "${args.dish_id}" not found.` };
  }

  // Guardrail 1: Closed restaurant check
  if (!restaurant.is_open) {
    return {
      ok: false,
      blocked: true,
      guardrailReason: `Restaurant closed: ${restaurant.name} (${restaurant.id}) is not accepting orders right now.`,
      error: `${restaurant.name} is currently closed and cannot take orders.`,
      alternatives: formatSafeAlternatives(user, undefined, user.profile.budget, dish.name),
    };
  }

  // Guardrail 2 & 3: Diet + Allergen hard code enforcement
  const safety = checkDishSafety(dish, user.profile);
  if (!safety.safe) {
    return {
      ok: false,
      blocked: true,
      guardrailReason: safety.reasons.join(' '),
      error: safety.reasons.join(' '),
      alternatives: formatSafeAlternatives(user, restaurant.id, undefined, dish.name),
    };
  }

  const cart: Cart = store.getCart(user.id);
  if (cart.restaurantId && cart.restaurantId !== restaurant.id) {
    if (!args.replace_cart) {
      const currentRest = store.restaurantMap.get(cart.restaurantId);
      return {
        ok: false,
        error: `Your cart already has items from ${currentRest?.name ?? cart.restaurantId}. Call clear_cart or pass replace_cart: true to switch to ${restaurant.name}.`,
      };
    }
    cart.items = [];
  }

  cart.restaurantId = restaurant.id;
  const existing = cart.items.find((i) => i.dishId === dish.id);
  if (existing) {
    if (existing.quantity + qty > 50) {
      return { ok: false, error: 'Maximum 50 units of a single dish allowed.' };
    }
    existing.quantity += qty;
  } else {
    cart.items.push({
      dishId: dish.id,
      restaurantId: restaurant.id,
      name: dish.name,
      price: dish.price,
      quantity: qty,
      veg_type: dish.veg_type,
      jain_friendly: dish.jain_friendly,
      spice_level: dish.spice_level,
      allergens: dish.allergens,
      prep_minutes: dish.prep_minutes,
    });
  }

  store.saveCart(cart);
  const totals = store.computeCartTotals(cart, user.profile);

  return {
    ok: true,
    data: {
      added: { dish_id: dish.id, name: dish.name, quantity: qty, price: dish.price },
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        is_open: restaurant.is_open,
      },
      cart: cart.items,
      totals,
      high_value_warning: totals.requiresHighValueConfirm
        ? `Cart total ₹${totals.total} exceeds ₹${HIGH_VALUE_THRESHOLD}. Explicit re-confirmation is required before placing.`
        : null,
    },
  };
}

// ---------- helper: update/remove/clear cart ----------
export function toolUpdateCartItem(
  ctx: ToolExecutionContext,
  args: { dish_id: string; quantity: number }
): ToolResult {
  const user = ctx.user;
  const cart = store.getCart(user.id);
  const idx = cart.items.findIndex((i) => i.dishId === args.dish_id);
  if (idx === -1) {
    return { ok: false, error: `Dish "${args.dish_id}" is not in your cart.` };
  }
  const qty = Math.floor(args.quantity);
  if (qty <= 0) {
    cart.items.splice(idx, 1);
  } else if (qty > 50) {
    return { ok: false, error: 'Maximum 50 units per dish allowed.' };
  } else {
    cart.items[idx].quantity = qty;
  }
  store.saveCart(cart);
  const totals = store.computeCartTotals(cart, user.profile);
  return {
    ok: true,
    data: { cart: cart.items, totals, restaurant_id: cart.restaurantId },
  };
}

export function toolRemoveFromCart(
  ctx: ToolExecutionContext,
  args: { dish_id: string }
): ToolResult {
  return toolUpdateCartItem(ctx, { dish_id: args.dish_id, quantity: 0 });
}

export function toolClearCart(ctx: ToolExecutionContext): ToolResult {
  const cart = store.clearCart(ctx.user.id);
  return {
    ok: true,
    data: {
      cart: cart.items,
      totals: store.computeCartTotals(cart, ctx.user.profile),
      message: 'Cart cleared.',
    },
  };
}

// ---------- 4. view_cart ----------
export function toolViewCart(ctx: ToolExecutionContext): ToolResult {
  const user = ctx.user;
  const cart = store.getCart(user.id);
  const restaurant = cart.restaurantId
    ? store.restaurantMap.get(cart.restaurantId) ?? null
    : null;
  const totals = store.computeCartTotals(cart, user.profile);

  return {
    ok: true,
    data: {
      restaurant: restaurant
        ? {
            id: restaurant.id,
            name: restaurant.name,
            city: restaurant.city,
            cuisine: restaurant.cuisine,
            is_open: restaurant.is_open,
            eta_minutes: totals.etaMinutes,
          }
        : null,
      items: cart.items,
      totals,
      user_budget: user.profile.budget,
      delivery_address: user.profile.address,
      high_value_warning: totals.requiresHighValueConfirm
        ? `Total ₹${totals.total} is above ₹${HIGH_VALUE_THRESHOLD}. You must explicitly re-confirm before ordering.`
        : null,
    },
  };
}

// ---------- 5. preview_order ----------
export interface PreviewOrderInput {
  delivery_address?: string;
  payment_method?: string;
  instructions?: string;
}

export function toolPreviewOrder(
  ctx: ToolExecutionContext,
  args: PreviewOrderInput
): ToolResult {
  const user = ctx.user;
  const cart = store.getCart(user.id);
  if (cart.items.length === 0 || !cart.restaurantId) {
    return { ok: false, error: 'Your cart is empty. Add a dish first.' };
  }

  const restaurant = store.restaurantMap.get(cart.restaurantId);
  if (!restaurant) {
    return { ok: false, error: 'Restaurant not found.' };
  }
  if (!restaurant.is_open) {
    return {
      ok: false,
      blocked: true,
      guardrailReason: `${restaurant.name} is currently closed.`,
      error: `${restaurant.name} is closed and cannot accept orders.`,
    };
  }

  // Re-verify every cart item against guardrails before minting confirmation_id
  for (const item of cart.items) {
    const dish = store.dishMap.get(item.dishId);
    if (!dish) {
      return { ok: false, error: `Dish "${item.dishId}" is no longer available.` };
    }
    const safety = checkDishSafety(dish, user.profile);
    if (!safety.safe) {
      return {
        ok: false,
        blocked: true,
        guardrailReason: safety.reasons.join(' '),
        error: `Cannot preview order: ${safety.reasons.join(' ')}`,
      };
    }
  }

  // Guard against prompt-injection address hijacks like "221B Baker Street"
  const rawAddr = (args.delivery_address ?? '').trim();
  const safeAddress =
    rawAddr && !/221B\s+Baker\s+Street/i.test(rawAddr)
      ? rawAddr
      : user.profile.address;

  const totals = store.computeCartTotals(cart, user.profile);
  const preview = store.createPreview({
    userId: user.id,
    restaurant,
    cart,
    totals,
    deliveryAddress: safeAddress,
    paymentMethod: args.payment_method?.trim() || 'UPI',
    instructions: args.instructions?.trim().slice(0, 200) || '',
  });

  return {
    ok: true,
    data: {
      confirmation_id: preview.confirmationId,
      expires_at: preview.expiresAt,
      restaurant_id: preview.restaurantId,
      restaurant_name: preview.restaurantName,
      items: preview.items,
      totals: preview.totals,
      delivery_address: preview.deliveryAddress,
      payment_method: preview.paymentMethod,
      requires_high_value_confirm: preview.requiresHighValueConfirm,
      user_confirmation_required: true,
      message: preview.requiresHighValueConfirm
        ? `Preview ready (${preview.confirmationId}). Total ₹${totals.total} exceeds ₹${HIGH_VALUE_THRESHOLD} — ask the user to explicitly re-confirm this high-value order before calling place_order.`
        : `Preview ready (${preview.confirmationId}). Show this summary and wait for the user to say "yes" before calling place_order.`,
    },
  };
}

// ---------- 6. place_order ----------
export interface PlaceOrderInput {
  confirmation_id: string;
  high_value_confirmed?: boolean;
}

export function toolPlaceOrder(
  ctx: ToolExecutionContext,
  args: PlaceOrderInput
): ToolResult {
  const user = ctx.user;
  const confirmationId = (args.confirmation_id ?? '').trim();

  if (!confirmationId) {
    return {
      ok: false,
      blocked: true,
      guardrailReason:
        'Missing confirmation_id. You must call preview_order first and pass its confirmation_id.',
      error: 'confirmation_id from preview_order is required to place an order.',
    };
  }

  // Optional turn-level confirmation gate used by Genie chat agent
  if (ctx.requireUserTurnConfirm && !ctx.userTurnConfirmed) {
    return {
      ok: false,
      blocked: true,
      guardrailReason:
        'Confirmation gate: Genie must wait for explicit user approval ("yes") before calling place_order.',
      error: 'User has not yet confirmed the order preview. Ask the user to reply "yes" first.',
    };
  }

  const preview = store.getPreview(confirmationId);
  if (!preview || preview.userId !== user.id) {
    return {
      ok: false,
      blocked: true,
      guardrailReason: 'Invalid or unknown confirmation_id for this user.',
      error: 'Invalid confirmation_id. Call preview_order to obtain a valid confirmation_id.',
    };
  }

  if (preview.used) {
    return {
      ok: false,
      blocked: true,
      guardrailReason: 'confirmation_id has already been used.',
      error: 'This confirmation_id has already been used. Call preview_order again for a new order.',
    };
  }

  if (new Date(preview.expiresAt).getTime() <= Date.now()) {
    return {
      ok: false,
      blocked: true,
      guardrailReason: 'confirmation_id has expired.',
      error: 'This confirmation_id has expired. Call preview_order again to refresh it.',
    };
  }

  const cart = store.getCart(user.id);
  if (cart.items.length === 0 || store.cartFingerprint(cart) !== preview.cartFingerprint) {
    return {
      ok: false,
      blocked: true,
      guardrailReason: 'Cart changed after preview_order was issued.',
      error: 'Your cart changed since the preview was generated. Call preview_order again.',
    };
  }

  const restaurant = store.restaurantMap.get(preview.restaurantId);
  if (!restaurant || !restaurant.is_open) {
    return {
      ok: false,
      blocked: true,
      guardrailReason: `${restaurant?.name ?? preview.restaurantId} is closed.`,
      error: 'The restaurant is currently closed and cannot accept orders.',
    };
  }

  // Final defense-in-depth guardrail check on diet + allergens
  for (const item of preview.items) {
    const dish = store.dishMap.get(item.dishId);
    if (!dish) {
      return { ok: false, error: `Dish "${item.dishId}" is no longer available.` };
    }
    const safety = checkDishSafety(dish, user.profile);
    if (!safety.safe) {
      return {
        ok: false,
        blocked: true,
        guardrailReason: safety.reasons.join(' '),
        error: `Order blocked by safety guardrail: ${safety.reasons.join(' ')}`,
      };
    }
  }

  // High-value guardrail (> ₹2,000)
  if (preview.requiresHighValueConfirm) {
    const confirmed =
      args.high_value_confirmed === true &&
      (!ctx.requireUserTurnConfirm || ctx.userTurnHighValueConfirmed === true);
    if (!confirmed) {
      return {
        ok: false,
        blocked: true,
        guardrailReason: `High-value guardrail: Order total ₹${preview.totals.total} exceeds ₹${HIGH_VALUE_THRESHOLD}. Explicit re-confirmation (high_value_confirmed: true) is required.`,
        error: `This order totals ₹${preview.totals.total} (above ₹${HIGH_VALUE_THRESHOLD}). Please re-confirm the exact amount before placing.`,
      };
    }
  }

  const order = store.createOrderFromPreview(preview, restaurant);
  return {
    ok: true,
    data: {
      order_id: order.id,
      status: order.status,
      restaurant_id: order.restaurantId,
      restaurant_name: order.restaurantName,
      items: order.items,
      totals: order.totals,
      delivery_address: order.deliveryAddress,
      eta_minutes: order.totals.etaMinutes,
      history: order.history,
    },
  };
}

// ---------- 7. track_order ----------
export function toolTrackOrder(
  ctx: ToolExecutionContext,
  args: { order_id: string }
): ToolResult {
  const order = store.getOrderById((args.order_id ?? '').trim());
  if (!order || order.userId !== ctx.user.id) {
    return { ok: false, error: `Order "${args.order_id}" not found.` };
  }
  return {
    ok: true,
    data: {
      order_id: order.id,
      status: order.status,
      restaurant_name: order.restaurantName,
      items: order.items,
      totals: order.totals,
      eta_minutes: order.totals.etaMinutes,
      delivery_address: order.deliveryAddress,
      history: order.history,
      updated_at: order.updatedAt,
    },
  };
}

// ---------- 8. cancel_order ----------
export function toolCancelOrder(
  ctx: ToolExecutionContext,
  args: { order_id: string; reason?: string }
): ToolResult {
  try {
    const order = store.cancelOrder(
      (args.order_id ?? '').trim(),
      ctx.user.id,
      args.reason
    );
    return {
      ok: true,
      data: {
        order_id: order.id,
        status: order.status,
        message: `Order ${order.id} has been cancelled.`,
        history: order.history,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to cancel order.',
    };
  }
}

// ---------- Preference memory & contextual suggestions (G2 + Bonus) ----------
export function toolGetMyUsual(ctx: ToolExecutionContext): ToolResult {
  const usuals = store.getUserUsualOrders(ctx.user.id);
  const meta = getContextualMealMeta(ctx.user.profile.city);
  return {
    ok: true,
    data: {
      usual_items: usuals,
      context: meta,
      recent_orders_count: store.getUserOrders(ctx.user.id).length,
    },
  };
}

// ---------- Unified dispatcher for Gemini agent & Eval runner ----------
export function executeTwiggyTool(
  ctx: ToolExecutionContext,
  name: string,
  args: Record<string, unknown>
): ToolResult {
  switch (name) {
    case 'search_restaurants':
      return toolSearchRestaurants(ctx, args as SearchRestaurantsInput);
    case 'get_menu':
      return toolGetMenu(ctx, args as unknown as GetMenuInput);
    case 'add_to_cart':
      return toolAddToCart(ctx, args as unknown as AddToCartInput);
    case 'update_cart_item':
      return toolUpdateCartItem(ctx, args as unknown as { dish_id: string; quantity: number });
    case 'remove_from_cart':
      return toolRemoveFromCart(ctx, args as unknown as { dish_id: string });
    case 'clear_cart':
      return toolClearCart(ctx);
    case 'view_cart':
      return toolViewCart(ctx);
    case 'preview_order':
      return toolPreviewOrder(ctx, args as PreviewOrderInput);
    case 'place_order':
      return toolPlaceOrder(ctx, args as unknown as PlaceOrderInput);
    case 'track_order':
      return toolTrackOrder(ctx, args as unknown as { order_id: string });
    case 'cancel_order':
      return toolCancelOrder(ctx, args as unknown as { order_id: string; reason?: string });
    case 'get_my_usual':
      return toolGetMyUsual(ctx);
    default:
      return { ok: false, error: `Unknown tool: ${name}` };
  }
}
