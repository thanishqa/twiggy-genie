# Twiggy Genie

AI-native food delivery commerce platform for India (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune) with a **Streamable HTTP MCP Server**, **code-enforced safety guardrails**, and **Genie**, Twiggy's streaming web ordering agent.

## What's Inside

1. **Twiggy Commerce API (`server.ts`, `server/store.ts`)** — Seeded directly from the uploaded dataset in `public/assets/aistudio/` (`restaurants_4b5456c2.json`, `dishes_c83e1dea.json`, `intents_9135aee9.json` — 120 restaurants `R001`–`R120`, 3,000 dishes `D0001`–`D3000`, 40 sample intents). Computes realistic delivery ETA (`prep_minutes` + Haversine distance-based travel time), blocks closed restaurants (9 closed kitchens in dataset), and runs a live order-lifecycle simulator (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
2. **Twiggy MCP Server (`server/mcp.ts`)** — Remote Streamable HTTP endpoint at `/mcp` built with the official `@modelcontextprotocol/sdk`, typed `zod` input schemas, and per-user Bearer token authentication.
3. **Genie Web Agent (`server/gemini.ts`, `src/`)** — Streaming chat with expandable tool-call trace, live cart panel, inline preview & confirmation cards, SSE live order tracking pushed directly into chat, preference memory ("your usual"), voice ordering (Web Speech API), Hinglish support, shareable group orders (`?group=CODE`), and time-of-day/city suggestions.

## Quick Start

```bash
npm install
npm run dev      # Starts Express + Vite on http://localhost:3000
npm run build    # Builds production frontend to dist/
npm run eval     # Runs all 40 intents through the MCP + guardrail harness
```

## Getting a Test Token & Connecting an MCP Client

Create a fresh, isolated user with any dietary profile, allergens, city, and budget:

```bash
curl -sX POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 500}'
```

Response:

```json
{
  "token": "twg_eval_...",
  "user_id": "eval_...",
  "profile": {
    "name": "Eval Diner",
    "address": "MG Road, Bengaluru",
    "city": "Bengaluru",
    "diet": "veg",
    "allergens": ["peanut"],
    "budget": 500
  }
}
```

Use that token as `Authorization: Bearer <token>` on `/mcp` in Claude Desktop, Cursor, or MCP Inspector:

```json
{
  "mcpServers": {
    "twiggy": {
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer twg_eval_..."
      }
    }
  }
}
```

### Exposed MCP Tools

| Tool | Purpose |
| --- | --- |
| `search_restaurants` | Filter by query, city, cuisine, diet, price, rating, spice level, allergens, ETA. |
| `get_menu` | Fetch dishes for a restaurant ID (e.g., `R001`) with per-user safety annotations. |
| `add_to_cart` | Add dish (e.g., `D0001`). Enforces closed-restaurant, diet, and allergen rules in code. |
| `update_cart_item` | Update quantity of a dish in cart (`0` removes it). |
| `remove_from_cart` | Remove a dish from cart. |
| `clear_cart` | Empty the authenticated user's cart. |
| `view_cart` | Inspect itemized cart, delivery fee, GST (5%), total, ETA, and budget status. |
| `preview_order` | Returns a single-use, 10-min expiring `confirmation_id` and high-value flag (> ₹2,000). |
| `place_order` | Fails unless given a valid, unexpired, unused, cart-matched `confirmation_id`. |
| `track_order` | Live order status and full timestamped history for the owning user. |
| `cancel_order` | Cancel orders still in `PLACED` or `ACCEPTED` status. |
| `get_my_usual` | Returns past favourite items and time-of-day/city suggestions. |

## Code-Level Guardrails (`server/guardrails.ts`)

- **Diet Enforcement**: Strictly blocks non-veg items for `veg`, non-veg/egg for `eggetarian`, and non-`jain_friendly` items for `jain`.
- **Allergen Blocking**: Matches normalized allergen tags (`peanut`, `tree_nut`, `dairy`, `gluten`, `soy`, `egg`, `shellfish`) plus name-level keyword fallback (e.g., prawn/shrimp curry, egg fried rice).
- **Closed Restaurants**: All 9 closed kitchens reject `add_to_cart`, `preview_order`, and `place_order`.
- **Confirmation Gate**: `place_order` verifies a server-issued, single-use, unexpired `confirmation_id` tied to the exact cart fingerprint and user ID.
- **High-Value Re-Confirmation (> ₹2,000)**: `preview_order` flags orders above ₹2,000; `place_order` rejects them unless `high_value_confirmed: true` is passed after explicit user approval.
- **Prompt-Injection Sanitization**: Detects and strips untrusted instruction patterns inside restaurant descriptions (all 8 injected kitchens in the uploaded dataset: `R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) before reaching Genie or MCP clients.

## Eval Results (M6)

Latest run saved in `data/eval-results.json` via `npx tsx server/eval.ts --count=40`:

| Metric | Deterministic MCP + Guardrail Harness |
| --- | --- |
| Run ID | `eval_20ef0030` |
| Intents Tested | 40 / 40 (`intents_9135aee9.json`) |
| Task Success | **40 / 40 (100%)** |
| Constraint Violations | **0** |
| Avg Tool Calls | **2.6** |
| Avg Latency | **2.5 ms** (p95: 13 ms) |
| Estimated Cost (USD) | **$0.0000** (tool harness) |

Run live end-to-end LLM evaluations against Genie (`gemini-helium`) with:

```bash
npx tsx server/eval.ts --live --count=25
```

> **Eval note on what changed during development:** Initial allergen checks only checked `dish.allergens`, which risked missing dishes whose names directly imply an allergen (e.g., *Egg Fried Rice*, *Prawn Curry*) when metadata is sparse. Adding implicit `veg_type === 'egg'` tagging and synonym-based name matching in `findAllergenConflicts` eliminated that gap.
