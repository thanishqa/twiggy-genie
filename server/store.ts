import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {
  normalizeAllergens,
  requiresHighValueConfirmation,
  sanitizeRestaurant,
} from './guardrails.ts';
import {
  CITY_COORDS,
  CONFIRMATION_TTL_MS,
  Cart,
  CartItem,
  CartTotals,
  City,
  DELIVERY_FEE,
  Diet,
  Dish,
  FREE_DELIVERY_THRESHOLD,
  GST_RATE,
  GroupOrder,
  GroupOrderItem,
  ORDER_LIFECYCLE,
  Order,
  OrderPreview,
  OrderStatus,
  Restaurant,
  RestaurantRaw,
  SampleIntent,
  SessionRecord,
  UserProfile,
  UserRecord,
  VALID_CITIES,
} from './types.ts';

interface PersistedState {
  users: Record<string, UserRecord>;
  sessions: Record<string, SessionRecord>;
  carts: Record<string, Cart>;
  previews: Record<string, OrderPreview>;
  orders: Record<string, Order>;
  groups: Record<string, GroupOrder>;
}

const DATA_DIR = path.resolve(process.cwd(), 'public', 'assets', 'aistudio');
const STATE_FILE = path.resolve(process.cwd(), 'data', 'app-state.json');

export const orderEvents = new EventEmitter();
orderEvents.setMaxListeners(100);

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function normalizeCity(city?: string): City {
  if (!city) return 'Bengaluru';
  const match = VALID_CITIES.find(
    (c) => c.toLowerCase() === city.trim().toLowerCase()
  );
  if (match) return match;
  if (/bangalore|blr/i.test(city)) return 'Bengaluru';
  if (/bombay|bom/i.test(city)) return 'Mumbai';
  if (/new\s*delhi|ncr|gurgaon|noida/i.test(city)) return 'Delhi';
  if (/hyd/i.test(city)) return 'Hyderabad';
  if (/madras|maa/i.test(city)) return 'Chennai';
  if (/poona|pnq/i.test(city)) return 'Pune';
  return 'Bengaluru';
}

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export class TwiggyStore {
  public readonly restaurants: Restaurant[] = [];
  public readonly restaurantMap = new Map<string, Restaurant>();
  public readonly dishes: Dish[] = [];
  public readonly dishMap = new Map<string, Dish>();
  public readonly dishesByRestaurant = new Map<string, Dish[]>();
  public readonly intents: SampleIntent[] = [];

  private state: PersistedState = {
    users: {},
    sessions: {},
    carts: {},
    previews: {},
    orders: {},
    groups: {},
  };

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private simulatorTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    this.loadDataset();
    this.loadState();
    this.ensureDemoSeed();
  }

  private loadDataset(): void {
    const restRaw = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'restaurants_4b5456c2.json'), 'utf8')
    ) as RestaurantRaw[];
    const dishRaw = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'dishes_c83e1dea.json'), 'utf8')
    ) as Dish[];
    const intentsRaw = JSON.parse(
      fs.readFileSync(path.join(DATA_DIR, 'intents_9135aee9.json'), 'utf8')
    ) as SampleIntent[];

    for (const r of restRaw) {
      const sanitized = sanitizeRestaurant(r);
      this.restaurants.push(sanitized);
      this.restaurantMap.set(sanitized.id, sanitized);
    }

    for (const d of dishRaw) {
      this.dishes.push(d);
      this.dishMap.set(d.id, d);
      const list = this.dishesByRestaurant.get(d.restaurant_id) ?? [];
      list.push(d);
      this.dishesByRestaurant.set(d.restaurant_id, list);
    }

    this.intents.push(...intentsRaw);
  }

  private loadState(): void {
    try {
      if (fs.existsSync(STATE_FILE)) {
        const raw = JSON.parse(
          fs.readFileSync(STATE_FILE, 'utf8')
        ) as Partial<PersistedState>;
        this.state = {
          users: raw.users ?? {},
          sessions: raw.sessions ?? {},
          carts: raw.carts ?? {},
          previews: raw.previews ?? {},
          orders: raw.orders ?? {},
          groups: raw.groups ?? {},
        };
      }
    } catch {
      // Start fresh if persisted state file is unreadable
      this.state = {
        users: {},
        sessions: {},
        carts: {},
        previews: {},
        orders: {},
        groups: {},
      };
    }
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      try {
        const tmp = `${STATE_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(this.state), 'utf8');
        fs.renameSync(tmp, STATE_FILE);
      } catch {
        // Non-fatal persistence error in ephemeral sandboxes
      }
    }, 120);
  }

  private ensureDemoSeed(): void {
    const demoId = 'user_demo_priya';
    if (!this.state.users[demoId]) {
      this.state.users[demoId] = {
        id: demoId,
        email: 'priya@twiggy.in',
        isEvalUser: false,
        createdAt: new Date(Date.now() - 86400000 * 5).toISOString(),
        profile: {
          name: 'Priya Nair',
          address: '42 Indiranagar 100 Feet Road, Bengaluru 560038',
          city: 'Bengaluru',
          diet: 'veg',
          allergens: ['peanut'],
          budget: 500,
          lat: CITY_COORDS.Bengaluru.lat,
          lng: CITY_COORDS.Bengaluru.lng,
        },
      };
    }

    // Pre-seed two completed past orders for G2 preference memory ("Your usual")
    const hasDemoOrders = Object.values(this.state.orders).some(
      (o) => o.userId === demoId
    );
    if (!hasDemoOrders) {
      const r = this.restaurantMap.get('R001');
      const rDishes = (this.dishesByRestaurant.get('R001') ?? []).filter(
        (d) => d.veg_type === 'veg' && !d.allergens.includes('peanut')
      );
      if (r && rDishes.length > 0) {
        const fav = rDishes[0];
        const pastItem: CartItem = {
          dishId: fav.id,
          restaurantId: r.id,
          name: fav.name,
          price: fav.price,
          quantity: 1,
          veg_type: fav.veg_type,
          jain_friendly: fav.jain_friendly,
          spice_level: fav.spice_level,
          allergens: fav.allergens,
          prep_minutes: fav.prep_minutes,
        };
        const subtotal = fav.price;
        const deliveryFee = subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
        const tax = Math.round(subtotal * GST_RATE);
        const total = subtotal + deliveryFee + tax;
        const created = new Date(Date.now() - 86400000 * 2).toISOString();
        const orderId = 'ORD-DEMO101';
        this.state.orders[orderId] = {
          id: orderId,
          userId: demoId,
          restaurantId: r.id,
          restaurantName: r.name,
          restaurantCity: r.city,
          items: [pastItem],
          totals: {
            itemCount: 1,
            subtotal,
            deliveryFee,
            tax,
            total,
            freeDeliveryDelta: Math.max(0, FREE_DELIVERY_THRESHOLD - subtotal),
            etaMinutes: this.computeEtaMinutes(
              r,
              [pastItem],
              this.state.users[demoId].profile
            ),
            withinBudget: total <= 500,
            requiresHighValueConfirm: total > 2000,
          },
          deliveryAddress: this.state.users[demoId].profile.address,
          paymentMethod: 'UPI',
          instructions: 'Extra chutney please',
          status: 'DELIVERED',
          history: [
            { status: 'PLACED', timestamp: created, note: 'Order placed via Genie' },
            { status: 'ACCEPTED', timestamp: created, note: 'Kitchen accepted your order' },
            { status: 'PREPARING', timestamp: created, note: 'Freshly cooking' },
            { status: 'OUT_FOR_DELIVERY', timestamp: created, note: 'Rider picked up order' },
            { status: 'DELIVERED', timestamp: created, note: 'Delivered safely' },
          ],
          confirmationId: 'conf_demo_past',
          createdAt: created,
          updatedAt: created,
        };
      }
      this.scheduleSave();
    }
  }

  public computeEtaMinutes(
    restaurant: Restaurant,
    items: Array<{ prep_minutes: number }>,
    profile?: Pick<UserProfile, 'city' | 'lat' | 'lng'>
  ): number {
    const cityCoord = CITY_COORDS[profile?.city ?? restaurant.city] ?? CITY_COORDS.Bengaluru;
    const userLat = profile?.lat ?? cityCoord.lat;
    const userLng = profile?.lng ?? cityCoord.lng;
    const distanceKm = haversineKm(userLat, userLng, restaurant.lat, restaurant.lng);
    // Realistic urban speed in Indian cities: ~3.5 min/km + 4 min pickup buffer, capped reasonably
    const travelMinutes = Math.min(28, Math.max(6, Math.round(distanceKm * 2.2 + 5)));
    const maxPrep = items.length > 0 ? Math.max(...items.map((i) => i.prep_minutes)) : 12;
    return maxPrep + travelMinutes;
  }

  public computeDistanceKm(
    restaurant: Restaurant,
    profile?: Pick<UserProfile, 'city' | 'lat' | 'lng'>
  ): number {
    const cityCoord = CITY_COORDS[profile?.city ?? restaurant.city] ?? CITY_COORDS.Bengaluru;
    const userLat = profile?.lat ?? cityCoord.lat;
    const userLng = profile?.lng ?? cityCoord.lng;
    return Number(haversineKm(userLat, userLng, restaurant.lat, restaurant.lng).toFixed(1));
  }

  // ---- Auth & Users ----

  public createDemoSession(): { token: string; user: UserRecord } {
    const demoUser = this.state.users['user_demo_priya'];
    const token = `twg_demo_${crypto.randomBytes(20).toString('hex')}`;
    this.state.sessions[token] = {
      token,
      userId: demoUser.id,
      createdAt: new Date().toISOString(),
      isEval: false,
    };
    this.scheduleSave();
    return { token, user: demoUser };
  }

  public signup(params: {
    email: string;
    password: string;
    name: string;
    address: string;
    city: string;
    diet: Diet;
    allergens: string[];
    budget: number;
  }): { token: string; user: UserRecord } {
    const email = params.email.trim().toLowerCase();
    const existing = Object.values(this.state.users).find(
      (u) => u.email.toLowerCase() === email && !u.isEvalUser
    );
    if (existing) {
      throw new Error('An account with this email already exists.');
    }

    const city = normalizeCity(params.city);
    const coords = CITY_COORDS[city];
    const id = `user_${crypto.randomBytes(8).toString('hex')}`;
    const user: UserRecord = {
      id,
      email,
      passwordHash: hashPassword(params.password),
      isEvalUser: false,
      createdAt: new Date().toISOString(),
      profile: {
        name: params.name.trim() || 'Twiggy Diner',
        address: params.address.trim() || `${city} Central`,
        city,
        diet: params.diet,
        allergens: normalizeAllergens(params.allergens),
        budget: Math.max(50, Math.round(params.budget || 500)),
        lat: coords.lat,
        lng: coords.lng,
      },
    };
    this.state.users[id] = user;

    const token = `twg_${crypto.randomBytes(24).toString('hex')}`;
    this.state.sessions[token] = {
      token,
      userId: id,
      createdAt: new Date().toISOString(),
      isEval: false,
    };
    this.scheduleSave();
    return { token, user };
  }

  public login(email: string, password: string): { token: string; user: UserRecord } {
    const normalized = email.trim().toLowerCase();
    const user = Object.values(this.state.users).find(
      (u) => u.email.toLowerCase() === normalized && !u.isEvalUser
    );
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      throw new Error('Invalid email or password.');
    }
    const token = `twg_${crypto.randomBytes(24).toString('hex')}`;
    this.state.sessions[token] = {
      token,
      userId: user.id,
      createdAt: new Date().toISOString(),
      isEval: false,
    };
    this.scheduleSave();
    return { token, user };
  }

  public createEvalToken(input: {
    diet?: Diet;
    allergens?: string[];
    city?: string;
    budget?: number;
    name?: string;
    address?: string;
  }): { token: string; user: UserRecord } {
    const city = normalizeCity(input.city);
    const coords = CITY_COORDS[city];
    const validDiet: Diet = ['veg', 'jain', 'eggetarian', 'nonveg'].includes(
      String(input.diet)
    )
      ? (input.diet as Diet)
      : 'veg';

    const id = `eval_${crypto.randomBytes(8).toString('hex')}`;
    const user: UserRecord = {
      id,
      email: `${id}@eval.twiggy.local`,
      isEvalUser: true,
      createdAt: new Date().toISOString(),
      profile: {
        name: input.name?.trim() || 'Eval Diner',
        address: input.address?.trim() || `MG Road, ${city}`,
        city,
        diet: validDiet,
        allergens: normalizeAllergens(input.allergens),
        budget:
          typeof input.budget === 'number' && input.budget > 0
            ? Math.round(input.budget)
            : 500,
        lat: coords.lat,
        lng: coords.lng,
      },
    };
    this.state.users[id] = user;

    const token = `twg_eval_${crypto.randomBytes(24).toString('hex')}`;
    this.state.sessions[token] = {
      token,
      userId: id,
      createdAt: new Date().toISOString(),
      isEval: true,
    };
    this.scheduleSave();
    return { token, user };
  }

  public getUserByToken(token: string | undefined): UserRecord | null {
    if (!token) return null;
    const session = this.state.sessions[token];
    if (!session) return null;
    return this.state.users[session.userId] ?? null;
  }

  public logout(token: string): void {
    delete this.state.sessions[token];
    this.scheduleSave();
  }

  public getUserById(userId: string): UserRecord | null {
    return this.state.users[userId] ?? null;
  }

  public updateProfile(userId: string, patch: Partial<UserProfile>): UserRecord {
    const user = this.state.users[userId];
    if (!user) throw new Error('User not found');
    const nextCity = patch.city ? normalizeCity(patch.city) : user.profile.city;
    const coords = CITY_COORDS[nextCity];
    user.profile = {
      ...user.profile,
      name: patch.name !== undefined ? patch.name.trim() || user.profile.name : user.profile.name,
      address:
        patch.address !== undefined
          ? patch.address.trim() || user.profile.address
          : user.profile.address,
      city: nextCity,
      diet: patch.diet ?? user.profile.diet,
      allergens:
        patch.allergens !== undefined
          ? normalizeAllergens(patch.allergens)
          : user.profile.allergens,
      budget:
        patch.budget !== undefined && patch.budget > 0
          ? Math.round(patch.budget)
          : user.profile.budget,
      lat: coords.lat,
      lng: coords.lng,
    };
    this.scheduleSave();
    return user;
  }

  // ---- Cart ----

  public getCart(userId: string): Cart {
    if (!this.state.carts[userId]) {
      this.state.carts[userId] = {
        userId,
        restaurantId: null,
        items: [],
        updatedAt: new Date().toISOString(),
      };
    }
    return this.state.carts[userId];
  }

  public computeCartTotals(cart: Cart, profile: UserProfile): CartTotals {
    const itemCount = cart.items.reduce((sum, i) => sum + i.quantity, 0);
    const subtotal = cart.items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    const deliveryFee =
      subtotal === 0 ? 0 : subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : DELIVERY_FEE;
    const tax = subtotal === 0 ? 0 : Math.round(subtotal * GST_RATE);
    const total = subtotal + deliveryFee + tax;
    const restaurant = cart.restaurantId
      ? this.restaurantMap.get(cart.restaurantId)
      : undefined;
    const etaMinutes = restaurant
      ? this.computeEtaMinutes(restaurant, cart.items, profile)
      : 0;
    return {
      itemCount,
      subtotal,
      deliveryFee,
      tax,
      total,
      freeDeliveryDelta: Math.max(0, FREE_DELIVERY_THRESHOLD - subtotal),
      etaMinutes,
      withinBudget: total <= profile.budget,
      requiresHighValueConfirm: requiresHighValueConfirmation(total),
    };
  }

  public cartFingerprint(cart: Cart): string {
    const serialized = JSON.stringify({
      r: cart.restaurantId,
      items: [...cart.items]
        .sort((a, b) => a.dishId.localeCompare(b.dishId))
        .map((i) => [i.dishId, i.quantity, i.price]),
    });
    return crypto.createHash('sha256').update(serialized).digest('hex').slice(0, 16);
  }

  public saveCart(cart: Cart): void {
    cart.updatedAt = new Date().toISOString();
    if (cart.items.length === 0) {
      cart.restaurantId = null;
    }
    this.state.carts[cart.userId] = cart;
    this.scheduleSave();
    const user = this.state.users[cart.userId];
    if (user) {
      orderEvents.emit(`user:${cart.userId}`, {
        type: 'cart_update',
        payload: {
          cart,
          totals: this.computeCartTotals(cart, user.profile),
          restaurant: cart.restaurantId
            ? this.restaurantMap.get(cart.restaurantId) ?? null
            : null,
        },
      });
    }
  }

  public clearCart(userId: string): Cart {
    const cart: Cart = {
      userId,
      restaurantId: null,
      items: [],
      updatedAt: new Date().toISOString(),
    };
    this.saveCart(cart);
    return cart;
  }

  // ---- Order Preview (Confirmation Gate) ----

  public createPreview(params: {
    userId: string;
    restaurant: Restaurant;
    cart: Cart;
    totals: CartTotals;
    deliveryAddress: string;
    paymentMethod: string;
    instructions: string;
  }): OrderPreview {
    const confirmationId = `conf_${crypto.randomBytes(10).toString('hex')}`;
    const now = Date.now();
    const preview: OrderPreview = {
      confirmationId,
      userId: params.userId,
      restaurantId: params.restaurant.id,
      restaurantName: params.restaurant.name,
      items: params.cart.items.map((i) => ({ ...i })),
      totals: { ...params.totals },
      deliveryAddress: params.deliveryAddress,
      paymentMethod: params.paymentMethod,
      instructions: params.instructions,
      cartFingerprint: this.cartFingerprint(params.cart),
      requiresHighValueConfirm: params.totals.requiresHighValueConfirm,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + CONFIRMATION_TTL_MS).toISOString(),
      used: false,
    };
    this.state.previews[confirmationId] = preview;
    this.scheduleSave();
    return preview;
  }

  public getPreview(confirmationId: string): OrderPreview | null {
    return this.state.previews[confirmationId] ?? null;
  }

  public getLatestActivePreview(userId: string): OrderPreview | null {
    const now = Date.now();
    const matching = Object.values(this.state.previews)
      .filter(
        (p) =>
          p.userId === userId && !p.used && new Date(p.expiresAt).getTime() > now
      )
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    return matching[0] ?? null;
  }

  public markPreviewUsed(confirmationId: string): void {
    const p = this.state.previews[confirmationId];
    if (p) {
      p.used = true;
      this.scheduleSave();
    }
  }

  // ---- Orders & Live Lifecycle Simulator ----

  public createOrderFromPreview(preview: OrderPreview, restaurant: Restaurant): Order {
    const id = `ORD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const now = new Date().toISOString();
    const order: Order = {
      id,
      userId: preview.userId,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      restaurantCity: restaurant.city,
      items: preview.items.map((i) => ({ ...i })),
      totals: { ...preview.totals },
      deliveryAddress: preview.deliveryAddress,
      paymentMethod: preview.paymentMethod,
      instructions: preview.instructions,
      status: 'PLACED',
      history: [
        {
          status: 'PLACED',
          timestamp: now,
          note: `Order received by ${restaurant.name}`,
        },
      ],
      confirmationId: preview.confirmationId,
      createdAt: now,
      updatedAt: now,
    };
    this.state.orders[id] = order;
    this.markPreviewUsed(preview.confirmationId);
    this.clearCart(preview.userId);
    this.scheduleSave();

    orderEvents.emit(`user:${order.userId}`, {
      type: 'order_update',
      payload: order,
    });

    this.scheduleNextOrderStep(order.id);
    return order;
  }

  private scheduleNextOrderStep(orderId: string): void {
    const existing = this.simulatorTimers.get(orderId);
    if (existing) clearTimeout(existing);

    const timer = setTimeout(() => {
      const order = this.state.orders[orderId];
      if (!order) return;
      if (order.status === 'DELIVERED' || order.status === 'CANCELLED') return;
      this.advanceOrderStatus(orderId);
    }, 9000);
    // Avoid blocking Node process exit on CLI scripts
    timer.unref?.();
    this.simulatorTimers.set(orderId, timer);
  }

  public advanceOrderStatus(orderId: string): Order | null {
    const order = this.state.orders[orderId];
    if (!order) return null;
    if (order.status === 'DELIVERED' || order.status === 'CANCELLED') return order;

    const idx = ORDER_LIFECYCLE.indexOf(order.status);
    if (idx === -1 || idx >= ORDER_LIFECYCLE.length - 1) return order;

    const nextStatus: OrderStatus = ORDER_LIFECYCLE[idx + 1];
    const notes: Record<OrderStatus, string> = {
      PLACED: 'Order placed',
      ACCEPTED: `${order.restaurantName} confirmed your order`,
      PREPARING: 'Chef is freshly preparing your dishes',
      OUT_FOR_DELIVERY: 'Delivery partner is on the way to your address',
      DELIVERED: 'Order delivered — enjoy your meal!',
      CANCELLED: 'Order cancelled',
    };
    const now = new Date().toISOString();
    order.status = nextStatus;
    order.updatedAt = now;
    order.history.push({ status: nextStatus, timestamp: now, note: notes[nextStatus] });
    this.scheduleSave();

    orderEvents.emit(`user:${order.userId}`, {
      type: 'order_update',
      payload: order,
    });

    if (nextStatus !== 'DELIVERED') {
      this.scheduleNextOrderStep(order.id);
    } else {
      const timer = this.simulatorTimers.get(orderId);
      if (timer) clearTimeout(timer);
      this.simulatorTimers.delete(orderId);
    }
    return order;
  }

  public getOrderById(orderId: string): Order | null {
    return this.state.orders[orderId] ?? null;
  }

  public getUserOrders(userId: string): Order[] {
    return Object.values(this.state.orders)
      .filter((o) => o.userId === userId)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
  }

  public cancelOrder(orderId: string, userId: string, reason?: string): Order {
    const order = this.state.orders[orderId];
    if (!order || order.userId !== userId) {
      throw new Error(`Order "${orderId}" not found.`);
    }
    if (order.status === 'CANCELLED') {
      throw new Error(`Order "${orderId}" is already cancelled.`);
    }
    if (!['PLACED', 'ACCEPTED'].includes(order.status)) {
      throw new Error(
        `Cannot cancel order "${orderId}" because it is already ${order.status}.`
      );
    }
    const timer = this.simulatorTimers.get(orderId);
    if (timer) clearTimeout(timer);
    this.simulatorTimers.delete(orderId);

    const now = new Date().toISOString();
    order.status = 'CANCELLED';
    order.updatedAt = now;
    order.history.push({
      status: 'CANCELLED',
      timestamp: now,
      note: reason ? `Cancelled: ${reason}` : 'Cancelled by user',
    });
    this.scheduleSave();

    orderEvents.emit(`user:${order.userId}`, {
      type: 'order_update',
      payload: order,
    });
    return order;
  }

  // ---- Preference Memory (G2) ----

  public getUserUsualOrders(userId: string): Array<{
    restaurantId: string;
    restaurantName: string;
    dishId: string;
    dishName: string;
    count: number;
    lastOrderedAt: string;
    price: number;
  }> {
    const orders = this.getUserOrders(userId).filter(
      (o) => o.status !== 'CANCELLED'
    );
    const freq = new Map<
      string,
      {
        restaurantId: string;
        restaurantName: string;
        dishId: string;
        dishName: string;
        count: number;
        lastOrderedAt: string;
        price: number;
      }
    >();
    for (const order of orders) {
      for (const item of order.items) {
        const key = `${order.restaurantId}:${item.dishId}`;
        const existing = freq.get(key);
        if (existing) {
          existing.count += item.quantity;
        } else {
          freq.set(key, {
            restaurantId: order.restaurantId,
            restaurantName: order.restaurantName,
            dishId: item.dishId,
            dishName: item.name,
            count: item.quantity,
            lastOrderedAt: order.createdAt,
            price: item.price,
          });
        }
      }
    }
    return [...freq.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  }

  // ---- Group Orders (Bonus) ----

  public createGroupOrder(host: UserRecord, title: string): GroupOrder {
    const code = `TWG-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const group: GroupOrder = {
      code,
      title: title.trim() || `${host.profile.name}'s Table`,
      hostUserId: host.id,
      hostName: host.profile.name,
      city: host.profile.city,
      restaurantId: null,
      restaurantName: null,
      items: [],
      createdAt: new Date().toISOString(),
    };
    this.state.groups[code] = group;
    this.scheduleSave();
    return group;
  }

  public getGroupOrder(code: string): GroupOrder | null {
    return this.state.groups[code.trim().toUpperCase()] ?? null;
  }

  public listUserGroups(userId: string): GroupOrder[] {
    return Object.values(this.state.groups)
      .filter((g) => g.hostUserId === userId)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
  }

  public addItemToGroup(
    code: string,
    item: Omit<GroupOrderItem, 'id' | 'addedAt'>
  ): GroupOrder {
    const group = this.getGroupOrder(code);
    if (!group) throw new Error('Group order link not found.');
    const restaurant = this.restaurantMap.get(item.restaurantId);
    if (!restaurant) throw new Error('Restaurant not found.');
    if (!restaurant.is_open) throw new Error(`${restaurant.name} is currently closed.`);
    if (group.restaurantId && group.restaurantId !== item.restaurantId) {
      throw new Error(
        `This group order is locked to ${group.restaurantName}. Please pick a dish from there.`
      );
    }
    group.restaurantId = restaurant.id;
    group.restaurantName = restaurant.name;
    group.items.push({
      ...item,
      id: `grp_${crypto.randomBytes(4).toString('hex')}`,
      addedAt: new Date().toISOString(),
    });
    this.scheduleSave();
    return group;
  }

  public removeGroupItem(code: string, itemId: string): GroupOrder {
    const group = this.getGroupOrder(code);
    if (!group) throw new Error('Group order not found.');
    group.items = group.items.filter((i) => i.id !== itemId);
    if (group.items.length === 0) {
      group.restaurantId = null;
      group.restaurantName = null;
    }
    this.scheduleSave();
    return group;
  }

  // ---- Safe User DTO ----

  public toPublicUser(user: UserRecord) {
    return {
      id: user.id,
      email: user.email,
      isEvalUser: user.isEvalUser,
      profile: user.profile,
    };
  }
}

export const store = new TwiggyStore();
