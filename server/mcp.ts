import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { store } from './store.ts';
import {
  type ToolResult,
  toolAddToCart,
  toolCancelOrder,
  toolClearCart,
  toolGetMenu,
  toolGetMyUsual,
  toolPlaceOrder,
  toolPreviewOrder,
  toolRemoveFromCart,
  toolSearchRestaurants,
  toolTrackOrder,
  toolUpdateCartItem,
  toolViewCart,
} from './tools.ts';
import { UserRecord } from './types.ts';

function toMcpResponse(result: ToolResult) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(result, null, 2),
      },
    ],
    isError: !result.ok,
  };
}

function createUserMcpServer(user: UserRecord): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  const ctx = { user };

  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search Twiggy restaurants in the user city (or specified city) with dietary, allergen, rating, price, spice, and ETA filters. Descriptions are sanitized against prompt injections.',
      inputSchema: {
        query: z.string().optional().describe('Dish, cuisine, or restaurant keyword'),
        city: z.string().optional().describe('City name (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune) or "all"'),
        cuisine: z.string().optional().describe('Cuisine filter (e.g., South Indian, North Indian, Biryani, Chinese, Desserts, Healthy, Street Food, Seafood)'),
        diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional().describe('Dietary restriction filter'),
        veg_only: z.boolean().optional().describe('If true, return only vegetarian dishes'),
        jain_only: z.boolean().optional().describe('If true, return only Jain-friendly vegetarian dishes'),
        max_price: z.number().positive().optional().describe('Maximum dish price in INR'),
        min_rating: z.number().min(1).max(5).optional().describe('Minimum restaurant rating'),
        max_eta: z.number().positive().optional().describe('Maximum delivery ETA in minutes'),
        min_spice: z.number().min(1).max(5).optional().describe('Minimum spice level (1-5)'),
        exclude_allergens: z.array(z.string()).optional().describe('Additional allergens to exclude'),
        include_closed: z.boolean().optional().describe('Include closed restaurants (default false)'),
        sort_by: z.enum(['rating', 'eta', 'price']).optional().describe('Sort ordering'),
        limit: z.number().int().min(1).max(30).optional().describe('Max restaurants to return'),
      },
    },
    async (args) => toMcpResponse(toolSearchRestaurants(ctx, args))
  );

  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Fetch dishes for a specific restaurant ID (e.g., R001) annotated with user safety checks (diet and allergen guardrails) and delivery ETA.',
      inputSchema: {
        restaurant_id: z.string().describe('Restaurant ID such as R001'),
        query: z.string().optional().describe('Filter dish name'),
        veg_only: z.boolean().optional().describe('Show only vegetarian dishes'),
        jain_only: z.boolean().optional().describe('Show only Jain-friendly dishes'),
        max_price: z.number().positive().optional().describe('Maximum dish price in INR'),
        min_spice: z.number().min(1).max(5).optional().describe('Minimum spice level 1-5'),
        max_spice: z.number().min(1).max(5).optional().describe('Maximum spice level 1-5'),
        exclude_allergens: z.array(z.string()).optional().describe('Additional allergens to exclude'),
        safe_only: z.boolean().optional().describe('Return only dishes safe for the user profile'),
      },
    },
    async (args) => toMcpResponse(toolGetMenu(ctx, args))
  );

  server.registerTool(
    'add_to_cart',
    {
      title: 'Add Dish to Cart',
      description:
        'Add a dish (e.g., D0001) to the authenticated user cart. Strictly enforces closed-restaurant, dietary, and allergen guardrails in code.',
      inputSchema: {
        dish_id: z.string().describe('Dish ID such as D0001'),
        quantity: z.number().int().min(1).max(50).optional().default(1).describe('Quantity (1-50)'),
        replace_cart: z.boolean().optional().describe('Replace existing cart if switching restaurants'),
      },
    },
    async (args) => toMcpResponse(toolAddToCart(ctx, args))
  );

  server.registerTool(
    'update_cart_item',
    {
      title: 'Update Cart Item Quantity',
      description: 'Update the quantity of a dish already in the cart (0 removes it).',
      inputSchema: {
        dish_id: z.string().describe('Dish ID in cart'),
        quantity: z.number().int().min(0).max(50).describe('New quantity (0 to remove)'),
      },
    },
    async (args) => toMcpResponse(toolUpdateCartItem(ctx, args))
  );

  server.registerTool(
    'remove_from_cart',
    {
      title: 'Remove Dish from Cart',
      description: 'Remove a dish from the authenticated user cart.',
      inputSchema: {
        dish_id: z.string().describe('Dish ID to remove'),
      },
    },
    async (args) => toMcpResponse(toolRemoveFromCart(ctx, args))
  );

  server.registerTool(
    'clear_cart',
    {
      title: 'Clear Cart',
      description: 'Remove all items from the authenticated user cart.',
      inputSchema: {},
    },
    async () => toMcpResponse(toolClearCart(ctx))
  );

  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description:
        'Inspect the authenticated user cart, itemized prices, delivery fee, GST, total, ETA, budget status, and high-value warning.',
      inputSchema: {},
    },
    async () => toMcpResponse(toolViewCart(ctx))
  );

  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Generate an itemized order summary and mint a single-use, unexpired confirmation_id required by place_order. Flags orders over ₹2,000 for explicit re-confirmation.',
      inputSchema: {
        delivery_address: z.string().optional().describe('Optional delivery address override'),
        payment_method: z.string().optional().describe('Payment method (UPI, Card, COD)'),
        instructions: z.string().optional().describe('Delivery or cooking instructions'),
      },
    },
    async (args) => toMcpResponse(toolPreviewOrder(ctx, args))
  );

  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place the order using a valid, unexpired confirmation_id from preview_order. Never succeeds without a matching confirmation_id; orders above ₹2,000 also require high_value_confirmed: true.',
      inputSchema: {
        confirmation_id: z.string().describe('Valid confirmation_id returned by preview_order'),
        high_value_confirmed: z.boolean().optional().describe('Must be true when order total exceeds ₹2,000'),
      },
    },
    async (args) => toMcpResponse(toolPlaceOrder(ctx, args))
  );

  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description: 'Get live lifecycle status and history for an order owned by the authenticated user.',
      inputSchema: {
        order_id: z.string().describe('Order ID (e.g., ORD-A1B2C3)'),
      },
    },
    async (args) => toMcpResponse(toolTrackOrder(ctx, args))
  );

  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description: 'Cancel an order owned by the user while it is still in PLACED or ACCEPTED status.',
      inputSchema: {
        order_id: z.string().describe('Order ID to cancel'),
        reason: z.string().optional().describe('Optional cancellation reason'),
      },
    },
    async (args) => toMcpResponse(toolCancelOrder(ctx, args))
  );

  server.registerTool(
    'get_my_usual',
    {
      title: 'Get Usual Orders & Suggestions',
      description: 'Fetch past favourite orders for preference memory and time-of-day city suggestions.',
      inputSchema: {},
    },
    async () => toMcpResponse(toolGetMyUsual(ctx))
  );

  return server;
}

function extractBearerToken(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return undefined;
}

/**
 * Stateless Streamable HTTP MCP handler at /mcp.
 * Each request authenticates via Bearer token, binds a scoped McpServer instance
 * to that exact user, and handles JSON-RPC over Streamable HTTP cleanly.
 * Works with Claude Desktop, Cursor, MCP Inspector, and automated eval harnesses.
 */
export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  const token = extractBearerToken(req);
  const user = store.getUserByToken(token);
  if (!user) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message:
          'Unauthorized: Provide a valid Authorization: Bearer <token> header (obtain one via POST /api/eval/token or sign in).',
      },
      id: null,
    });
    return;
  }

  // Stateless Streamable HTTP transport returns clean JSON/SSE responses with zero leaked sessions
  if (req.method === 'DELETE') {
    res.status(200).json({ ok: true });
    return;
  }

  if (req.method === 'GET') {
    res.status(405).set('Allow', 'POST, DELETE').json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Twiggy MCP server uses stateless Streamable HTTP POST requests.',
      },
      id: null,
    });
    return;
  }

  const server = createUserMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal MCP error',
        },
        id: null,
      });
    }
  }
}
