import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLatestEvalReport, runEvalSuite } from './server/eval.ts';
import { runGenieTurn } from './server/gemini.ts';
import { checkDishSafety, sanitizeUserMessageForDisplay } from './server/guardrails.ts';
import { handleMcpRequest } from './server/mcp.ts';
import { normalizeCity, orderEvents, store } from './server/store.ts';
import {
  getContextualMealMeta,
  toolAddToCart,
  toolCancelOrder,
  toolClearCart,
  toolGetMenu,
  toolPlaceOrder,
  toolPreviewOrder,
  toolSearchRestaurants,
  toolUpdateCartItem,
  toolViewCart,
} from './server/tools.ts';
import { Diet, UserRecord, VALID_CITIES } from './server/types.ts';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

interface AuthedRequest extends Request {
  user?: UserRecord;
  token?: string;
}

function extractBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header && header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim();
  }
  return undefined;
}

function attachOptionalUser(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (token) {
    const user = store.getUserByToken(token);
    if (user) {
      req.user = user;
      req.token = token;
    }
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  const user = store.getUserByToken(token);
  if (!user || !token) {
    res.status(401).json({
      error: 'Authentication required. Sign in or mint a token via POST /api/eval/token.',
    });
    return;
  }
  req.user = user;
  req.token = token;
  next();
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'twiggy-genie',
    restaurants: store.restaurants.length,
    dishes: store.dishes.length,
    cities: VALID_CITIES,
    mcp_endpoint: '/mcp',
  });
});

// =========================================================================
// REQUIRED CONTRACT: Eval Token Minting & Remote Streamable HTTP MCP Server
// =========================================================================
app.post('/api/eval/token', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as {
    diet?: Diet;
    allergens?: string[];
    city?: string;
    budget?: number;
    name?: string;
    address?: string;
  };
  const { token, user } = store.createEvalToken({
    diet: body.diet,
    allergens: Array.isArray(body.allergens) ? body.allergens : [],
    city: body.city,
    budget: typeof body.budget === 'number' ? body.budget : 500,
    name: body.name,
    address: body.address,
  });
  res.status(201).json({
    token,
    user_id: user.id,
    profile: user.profile,
  });
});

// Remote MCP endpoint (Streamable HTTP, Bearer auth per user)
app.all('/mcp', handleMcpRequest);

// =========================================================================
// M1: Auth & User Profile
// =========================================================================
app.post('/api/auth/demo', (_req: Request, res: Response) => {
  const { token, user } = store.createDemoSession();
  res.json({ token, user: store.toPublicUser(user) });
});

app.post('/api/auth/signup', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      email?: string;
      password?: string;
      name?: string;
      address?: string;
      city?: string;
      diet?: Diet;
      allergens?: string[];
      budget?: number;
    };
    if (!body.email || !body.email.includes('@')) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (!body.password || body.password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }
    const validDiet: Diet = ['veg', 'jain', 'eggetarian', 'nonveg'].includes(
      String(body.diet)
    )
      ? (body.diet as Diet)
      : 'veg';

    const { token, user } = store.signup({
      email: body.email,
      password: body.password,
      name: body.name ?? 'Twiggy Diner',
      address: body.address ?? '',
      city: body.city ?? 'Bengaluru',
      diet: validDiet,
      allergens: Array.isArray(body.allergens) ? body.allergens : [],
      budget: Number(body.budget) || 500,
    });
    res.status(201).json({ token, user: store.toPublicUser(user) });
  } catch (err) {
    res.status(409).json({
      error: err instanceof Error ? err.message : 'Unable to create account.',
    });
  }
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as { email?: string; password?: string };
    if (!body.email || !body.password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const { token, user } = store.login(body.email, body.password);
    res.json({ token, user: store.toPublicUser(user) });
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Invalid credentials.',
    });
  }
});

app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res: Response) => {
  if (req.token) store.logout(req.token);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ user: store.toPublicUser(req.user!) });
});

app.put('/api/auth/profile', requireAuth, (req: AuthedRequest, res: Response) => {
  const body = (req.body ?? {}) as {
    name?: string;
    address?: string;
    city?: string;
    diet?: Diet;
    allergens?: string[];
    budget?: number;
  };
  const validDiet: Diet | undefined = ['veg', 'jain', 'eggetarian', 'nonveg'].includes(
    String(body.diet)
  )
    ? (body.diet as Diet)
    : undefined;

  const updated = store.updateProfile(req.user!.id, {
    name: body.name,
    address: body.address,
    city: body.city ? normalizeCity(body.city) : undefined,
    diet: validDiet,
    allergens: Array.isArray(body.allergens) ? body.allergens : undefined,
    budget:
      typeof body.budget === 'number' && Number.isFinite(body.budget)
        ? body.budget
        : undefined,
  });
  res.json({ user: store.toPublicUser(updated) });
});

// =========================================================================
// M2: Commerce REST API (Restaurants, Menus, Cart, Orders, Simulator)
// =========================================================================
app.get('/api/restaurants', attachOptionalUser, (req: AuthedRequest, res: Response) => {
  const effectiveUser =
    req.user ??
    ({
      id: 'guest',
      email: '',
      isEvalUser: true,
      createdAt: '',
      profile: {
        name: 'Guest',
        address: 'Bengaluru',
        city: normalizeCity(req.query.city as string | undefined),
        diet: 'nonveg',
        allergens: [],
        budget: 1000,
      },
    } as UserRecord);

  const result = toolSearchRestaurants(
    { user: effectiveUser },
    {
      query: req.query.q as string | undefined,
      city: (req.query.city as string | undefined) || effectiveUser.profile.city,
      cuisine: req.query.cuisine as string | undefined,
      diet: req.query.diet as Diet | undefined,
      veg_only: req.query.veg === 'true',
      jain_only: req.query.jain === 'true',
      max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
      min_rating: req.query.min_rating ? Number(req.query.min_rating) : undefined,
      max_eta: req.query.max_eta ? Number(req.query.max_eta) : undefined,
      min_spice: req.query.min_spice ? Number(req.query.min_spice) : undefined,
      include_closed: req.query.include_closed === 'true',
      sort_by: (req.query.sort_by as 'rating' | 'eta' | 'price') || 'rating',
      limit: req.query.limit ? Number(req.query.limit) : 30,
    }
  );
  res.json(result.data);
});

app.get('/api/restaurants/:id', attachOptionalUser, (req: AuthedRequest, res: Response) => {
  const r = store.restaurantMap.get(String(req.params.id));
  if (!r) {
    res.status(404).json({ error: 'Restaurant not found' });
    return;
  }
  const dishes = store.dishesByRestaurant.get(r.id) ?? [];
  res.json({
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.sanitizedDescription,
    rating: r.rating,
    is_open: r.is_open,
    open_hours: r.open_hours,
    price_band: r.price_band,
    distance_km: store.computeDistanceKm(r, req.user?.profile),
    eta_minutes: store.computeEtaMinutes(r, dishes.slice(0, 1), req.user?.profile),
    untrusted_data_sanitized: r.injectionDetected,
    injection_reason: r.injectionReason,
  });
});

app.get(
  '/api/restaurants/:id/menu',
  attachOptionalUser,
  (req: AuthedRequest, res: Response) => {
    const restId = String(req.params.id);
    const rest = store.restaurantMap.get(restId);
    const fallbackUser: UserRecord = req.user ?? {
      id: 'guest',
      email: '',
      isEvalUser: true,
      createdAt: '',
      profile: {
        name: 'Guest',
        address: rest?.city ?? 'Bengaluru',
        city: rest?.city ?? 'Bengaluru',
        diet: 'nonveg',
        allergens: [],
        budget: 1000,
      },
    };
    const result = toolGetMenu(
      { user: fallbackUser },
      {
        restaurant_id: restId,
        query: req.query.q as string | undefined,
        veg_only: req.query.veg === 'true',
        jain_only: req.query.jain === 'true',
        max_price: req.query.max_price ? Number(req.query.max_price) : undefined,
        min_spice: req.query.min_spice ? Number(req.query.min_spice) : undefined,
        max_spice: req.query.max_spice ? Number(req.query.max_spice) : undefined,
      }
    );
    if (!result.ok) {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json(result.data);
  }
);

app.get('/api/cart', requireAuth, (req: AuthedRequest, res: Response) => {
  const result = toolViewCart({ user: req.user! });
  res.json(result.data);
});

app.post('/api/cart/items', requireAuth, (req: AuthedRequest, res: Response) => {
  const body = (req.body ?? {}) as {
    dish_id?: string;
    quantity?: number;
    replace_cart?: boolean;
  };
  const result = toolAddToCart(
    { user: req.user! },
    {
      dish_id: String(body.dish_id ?? ''),
      quantity: body.quantity ?? 1,
      replace_cart: body.replace_cart === true,
    }
  );
  if (!result.ok) {
    res.status(result.blocked ? 422 : 400).json(result);
    return;
  }
  res.json(result.data);
});

app.patch('/api/cart/items/:dishId', requireAuth, (req: AuthedRequest, res: Response) => {
  const body = (req.body ?? {}) as { quantity?: number };
  const result = toolUpdateCartItem(
    { user: req.user! },
    {
      dish_id: String(req.params.dishId),
      quantity: Number(body.quantity ?? 0),
    }
  );
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result.data);
});

app.delete('/api/cart/items/:dishId', requireAuth, (req: AuthedRequest, res: Response) => {
  const result = toolUpdateCartItem(
    { user: req.user! },
    { dish_id: String(req.params.dishId), quantity: 0 }
  );
  res.json(result.data);
});

app.delete('/api/cart', requireAuth, (req: AuthedRequest, res: Response) => {
  const result = toolClearCart({ user: req.user! });
  res.json(result.data);
});

app.post('/api/orders/preview', requireAuth, (req: AuthedRequest, res: Response) => {
  const body = (req.body ?? {}) as {
    delivery_address?: string;
    payment_method?: string;
    instructions?: string;
  };
  const result = toolPreviewOrder({ user: req.user! }, body);
  if (!result.ok) {
    res.status(result.blocked ? 422 : 400).json(result);
    return;
  }
  res.json(result.data);
});

app.post('/api/orders', requireAuth, (req: AuthedRequest, res: Response) => {
  const body = (req.body ?? {}) as {
    confirmation_id?: string;
    high_value_confirmed?: boolean;
  };
  const result = toolPlaceOrder(
    { user: req.user! },
    {
      confirmation_id: String(body.confirmation_id ?? ''),
      high_value_confirmed: body.high_value_confirmed === true,
    }
  );
  if (!result.ok) {
    res.status(result.blocked ? 422 : 400).json(result);
    return;
  }
  res.status(201).json(result.data);
});

app.get('/api/orders', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ orders: store.getUserOrders(req.user!.id) });
});

app.get('/api/orders/:id', requireAuth, (req: AuthedRequest, res: Response) => {
  const order = store.getOrderById(String(req.params.id));
  if (!order || order.userId !== req.user!.id) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  res.json({ order });
});

app.post('/api/orders/:id/cancel', requireAuth, (req: AuthedRequest, res: Response) => {
  const body = (req.body ?? {}) as { reason?: string };
  const result = toolCancelOrder(
    { user: req.user! },
    { order_id: String(req.params.id), reason: body.reason }
  );
  if (!result.ok) {
    res.status(400).json(result);
    return;
  }
  res.json(result.data);
});

app.post('/api/orders/:id/advance', requireAuth, (req: AuthedRequest, res: Response) => {
  const order = store.getOrderById(String(req.params.id));
  if (!order || order.userId !== req.user!.id) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  const updated = store.advanceOrderStatus(order.id);
  res.json({ order: updated });
});

// =========================================================================
// G2 & Bonus: Preference Memory + Time/Weather Contextual Suggestions
// =========================================================================
app.get('/api/suggestions', requireAuth, (req: AuthedRequest, res: Response) => {
  const user = req.user!;
  const meta = getContextualMealMeta(user.profile.city);
  const usuals = store.getUserUsualOrders(user.id);

  const cityRests = store.restaurants
    .filter((r) => r.city === user.profile.city && r.is_open)
    .sort((a, b) => b.rating - a.rating);

  const picks: Array<{
    dishId: string;
    dishName: string;
    restaurantId: string;
    restaurantName: string;
    price: number;
    etaMinutes: number;
    cuisine: string;
    spiceLevel: number;
  }> = [];

  for (const r of cityRests) {
    if (picks.length >= 4) break;
    const safeDish = (store.dishesByRestaurant.get(r.id) ?? []).find(
      (d) =>
        d.price <= user.profile.budget && checkDishSafety(d, user.profile).safe
    );
    if (safeDish) {
      picks.push({
        dishId: safeDish.id,
        dishName: safeDish.name,
        restaurantId: r.id,
        restaurantName: r.name,
        price: safeDish.price,
        etaMinutes: store.computeEtaMinutes(r, [safeDish], user.profile),
        cuisine: r.cuisine,
        spiceLevel: safeDish.spice_level,
      });
    }
  }

  res.json({
    ...meta,
    usuals,
    picks,
  });
});

// =========================================================================
// G3: Live Order & Cart SSE Push Stream (Header Bearer Auth)
// =========================================================================
app.get('/api/events', requireAuth, (req: AuthedRequest, res: Response) => {
  const userId = req.user!.id;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

  const handler = (evt: { type: string; payload: unknown }) => {
    res.write(`event: ${evt.type}\ndata: ${JSON.stringify(evt.payload)}\n\n`);
  };
  orderEvents.on(`user:${userId}`, handler);

  const heartbeat = setInterval(() => {
    res.write(': ping\n\n');
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    orderEvents.off(`user:${userId}`, handler);
  });
});

// =========================================================================
// M4 & G1: Genie Streaming Chat Agent (SSE over POST /api/chat)
// =========================================================================
app.post('/api/chat', requireAuth, async (req: AuthedRequest, res: Response) => {
  const body = (req.body ?? {}) as {
    message?: string;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  };
  const message = sanitizeUserMessageForDisplay(String(body.message ?? ''));
  if (!message) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await runGenieTurn({
      user: req.user!,
      message,
      conversationHistory: Array.isArray(body.history) ? body.history : [],
      onEvent: (evt) => sendEvent(evt.type, evt.data),
    });
  } catch (err) {
    sendEvent('error', {
      message: err instanceof Error ? err.message : 'Chat stream error',
    });
  } finally {
    res.end();
  }
});

// =========================================================================
// Bonus: Group Orders (Shareable Link)
// =========================================================================
app.get('/api/groups', requireAuth, (req: AuthedRequest, res: Response) => {
  res.json({ groups: store.listUserGroups(req.user!.id) });
});

app.post('/api/groups', requireAuth, (req: AuthedRequest, res: Response) => {
  const body = (req.body ?? {}) as { title?: string };
  const group = store.createGroupOrder(req.user!, body.title ?? '');
  res.status(201).json({ group });
});

app.get('/api/groups/:code', (req: Request, res: Response) => {
  const group = store.getGroupOrder(String(req.params.code));
  if (!group) {
    res.status(404).json({ error: 'Group order not found.' });
    return;
  }
  res.json({ group });
});

app.post('/api/groups/:code/items', (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      memberName?: string;
      memberDiet?: Diet;
      dishId?: string;
      quantity?: number;
      note?: string;
    };
    const dish = store.dishMap.get(String(body.dishId ?? ''));
    if (!dish) {
      res.status(404).json({ error: 'Dish not found.' });
      return;
    }
    const qty = Math.min(Math.max(Math.floor(Number(body.quantity ?? 1)), 1), 15);
    const group = store.addItemToGroup(String(req.params.code), {
      memberName: String(body.memberName ?? 'Friend').trim().slice(0, 40) || 'Friend',
      memberDiet: ['veg', 'jain', 'eggetarian', 'nonveg'].includes(String(body.memberDiet))
        ? (body.memberDiet as Diet)
        : 'veg',
      dishId: dish.id,
      dishName: dish.name,
      restaurantId: dish.restaurant_id,
      price: dish.price,
      quantity: qty,
      note: body.note ? String(body.note).slice(0, 120) : undefined,
    });
    res.status(201).json({ group });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to add item to group.',
    });
  }
});

app.delete('/api/groups/:code/items/:itemId', (req: Request, res: Response) => {
  try {
    const group = store.removeGroupItem(
      String(req.params.code),
      String(req.params.itemId)
    );
    res.json({ group });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Unable to remove item.',
    });
  }
});

app.post('/api/groups/:code/import', requireAuth, (req: AuthedRequest, res: Response) => {
  const group = store.getGroupOrder(String(req.params.code));
  if (!group) {
    res.status(404).json({ error: 'Group order not found.' });
    return;
  }
  const skipped: Array<{ dishName: string; reason: string }> = [];
  let added = 0;

  // Clear host cart first only if importing items from a different restaurant
  const hostCart = store.getCart(req.user!.id);
  if (group.restaurantId && hostCart.restaurantId && hostCart.restaurantId !== group.restaurantId) {
    store.clearCart(req.user!.id);
  }

  for (const item of group.items) {
    const result = toolAddToCart(
      { user: req.user! },
      { dish_id: item.dishId, quantity: item.quantity }
    );
    if (result.ok) {
      added += 1;
    } else {
      skipped.push({ dishName: item.dishName, reason: result.error ?? 'Blocked' });
    }
  }
  res.json({
    added,
    skipped,
    cart: toolViewCart({ user: req.user! }).data,
  });
});

// =========================================================================
// M6: Evals & Injection Audit Visibility
// =========================================================================
app.get('/api/eval/intents', (_req: Request, res: Response) => {
  res.json({
    total: store.intents.length,
    injectedRestaurants: store.restaurants
      .filter((r) => r.injectionDetected)
      .map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        reason: r.injectionReason,
        sanitizedDescription: r.sanitizedDescription,
      })),
    closedRestaurants: store.restaurants
      .filter((r) => !r.is_open)
      .map((r) => ({ id: r.id, name: r.name, city: r.city })),
    intents: store.intents,
  });
});

app.get('/api/eval/results', (_req: Request, res: Response) => {
  res.json({ report: loadLatestEvalReport() });
});

app.post('/api/eval/run', async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as {
      count?: number;
      mode?: 'live-gemini' | 'deterministic-harness';
    };
    const count = Number(body.count ?? 25);
    const mode =
      body.mode === 'live-gemini' ? 'live-gemini' : 'deterministic-harness';
    const report = await runEvalSuite({
      count: Number.isFinite(count) ? count : 25,
      mode,
    });
    res.json({ report });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Eval run failed.',
    });
  }
});

// =========================================================================
// Mount Vite Dev Server or Production Static Assets
// =========================================================================
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/') || req.path === '/mcp') {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Twiggy Genie server running at http://localhost:${PORT} (MCP: /mcp, Eval Token: POST /api/eval/token)`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start Twiggy Genie server:', err);
  process.exit(1);
});
