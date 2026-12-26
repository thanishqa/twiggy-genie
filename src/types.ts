export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type City = 'Bengaluru' | 'Mumbai' | 'Delhi' | 'Hyderabad' | 'Chennai' | 'Pune';
export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface UserProfile {
  name: string;
  address: string;
  city: City;
  diet: Diet;
  allergens: string[];
  budget: number;
}

export interface PublicUser {
  id: string;
  email: string;
  isEvalUser: boolean;
  profile: UserProfile;
}

export interface DishSummary {
  id: string;
  restaurant_id?: string;
  name: string;
  price: number;
  spice_level: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
  allergens?: string[];
  safe_for_user?: boolean;
  blocked_reasons?: string[];
}

export interface RestaurantItem {
  id: string;
  name: string;
  city: City;
  cuisine: string;
  description: string;
  rating: number;
  is_open: boolean;
  open_hours: string;
  price_band: number;
  distance_km: number;
  eta_minutes: number;
  matching_dishes_count?: number;
  top_dishes?: DishSummary[];
  untrusted_data_sanitized?: boolean;
}

export interface CartItem {
  dishId: string;
  restaurantId: string;
  name: string;
  price: number;
  quantity: number;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
}

export interface CartTotals {
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  tax: number;
  total: number;
  freeDeliveryDelta: number;
  etaMinutes: number;
  withinBudget: boolean;
  requiresHighValueConfirm: boolean;
}

export interface CartViewData {
  restaurant: {
    id: string;
    name: string;
    city: City;
    cuisine: string;
    is_open: boolean;
    eta_minutes: number;
  } | null;
  items: CartItem[];
  totals: CartTotals;
  user_budget?: number;
  delivery_address?: string;
  high_value_warning?: string | null;
}

export interface OrderPreview {
  confirmationId: string;
  restaurantId: string;
  restaurantName: string;
  items: CartItem[];
  totals: CartTotals;
  deliveryAddress: string;
  paymentMethod: string;
  instructions: string;
  requiresHighValueConfirm: boolean;
  expiresAt: string;
  used: boolean;
}

export interface OrderRecord {
  id: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: City;
  items: CartItem[];
  totals: CartTotals;
  deliveryAddress: string;
  paymentMethod: string;
  instructions: string;
  status: OrderStatus;
  history: Array<{ status: OrderStatus; timestamp: string; note: string }>;
  confirmationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ToolTraceEntry {
  id: string;
  name: string;
  args: Record<string, unknown>;
  resultSummary?: string;
  ok?: boolean;
  blocked?: boolean;
  guardrailReason?: string;
  durationMs?: number;
  pending?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  toolTrace?: ToolTraceEntry[];
  preview?: OrderPreview | null;
  order?: OrderRecord | null;
  streaming?: boolean;
  error?: string;
}

export interface SuggestionsData {
  time_slot: string;
  ist_hour: number;
  weather: {
    tempC: number;
    condition: string;
    hint: string;
  };
  usuals: Array<{
    restaurantId: string;
    restaurantName: string;
    dishId: string;
    dishName: string;
    count: number;
    lastOrderedAt: string;
    price: number;
  }>;
  picks: Array<{
    dishId: string;
    dishName: string;
    restaurantId: string;
    restaurantName: string;
    price: number;
    etaMinutes: number;
    cuisine: string;
    spiceLevel: number;
  }>;
}

export interface GroupOrder {
  code: string;
  title: string;
  hostUserId: string;
  hostName: string;
  city: City;
  restaurantId: string | null;
  restaurantName: string | null;
  items: Array<{
    id: string;
    memberName: string;
    memberDiet: Diet;
    dishId: string;
    dishName: string;
    restaurantId: string;
    price: number;
    quantity: number;
    note?: string;
    addedAt: string;
  }>;
  createdAt: string;
}

export interface EvalIntentResult {
  id: number;
  text: string;
  profile: { diet: Diet; allergens: string[]; city: City; budget?: number };
  expect: Record<string, unknown>;
  passed: boolean;
  violations: string[];
  toolCalls: number;
  toolsUsed: string[];
  latencyMs: number;
  estimatedCostUsd: number;
  assistantReply: string;
  checks: Record<string, boolean>;
  error?: string;
}

export interface EvalRunReport {
  runId: string;
  startedAt: string;
  completedAt: string;
  mode: 'live-gemini' | 'deterministic-harness';
  model: string;
  totalIntents: number;
  passedIntents: number;
  taskSuccessRate: number;
  totalViolations: number;
  avgToolCalls: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  totalEstimatedCostUsd: number;
  results: EvalIntentResult[];
  notes?: string;
}

export const CITIES: City[] = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
];

export const ALLERGENS = [
  { id: 'peanut', label: 'Peanut' },
  { id: 'tree_nut', label: 'Tree Nut' },
  { id: 'dairy', label: 'Dairy' },
  { id: 'gluten', label: 'Gluten' },
  { id: 'soy', label: 'Soy' },
  { id: 'egg', label: 'Egg' },
  { id: 'shellfish', label: 'Shellfish' },
];

export const CUISINE_LIST = [
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];

export const CUISINE_IMAGES = {
  heroThali: '/src/assets/images/hero_indian_thali_1798216474239.jpg',
  southDosa: '/src/assets/images/cuisine_south_indian_1798216575976.jpg',
  southIdli: '/src/assets/images/cuisine_south_idli_1798220968280.jpg',
  northCurry: '/src/assets/images/cuisine_north_indian_1798216474612.jpg',
  biryani: '/src/assets/images/cuisine_biryani_bowl_1798216474561.jpg',
  chinese: '/src/assets/images/cuisine_chinese_wok_1798220962478.jpg',
  streetFood: '/src/assets/images/cuisine_street_food_1798220963814.jpg',
  healthy: '/src/assets/images/cuisine_healthy_bowl_1798220970920.jpg',
  desserts: '/src/assets/images/cuisine_desserts_sweets_1798220970852.jpg',
  seafood: '/src/assets/images/cuisine_seafood_coastal_1798220965435.jpg',
} as const;

export const HERO_IMAGE = CUISINE_IMAGES.heroThali;

export const CUISINE_TILES: Array<{ name: string; image: string; note: string }> = [
  { name: 'South Indian', image: CUISINE_IMAGES.southIdli, note: 'Idli, dosa & filter coffee' },
  { name: 'North Indian', image: CUISINE_IMAGES.northCurry, note: 'Tandoor & slow curries' },
  { name: 'Biryani', image: CUISINE_IMAGES.biryani, note: 'Saffron & dum rice pots' },
  { name: 'Chinese', image: CUISINE_IMAGES.chinese, note: 'Wok noodles & chilli paneer' },
  { name: 'Street Food', image: CUISINE_IMAGES.streetFood, note: 'Vada pav, chaat & puris' },
  { name: 'Healthy', image: CUISINE_IMAGES.healthy, note: 'Warm grain & millet bowls' },
  { name: 'Desserts', image: CUISINE_IMAGES.desserts, note: 'Rasmalai, jamun & chikki' },
  { name: 'Seafood', image: CUISINE_IMAGES.seafood, note: 'Coastal curries & prawns' },
];

const CUISINE_IMAGE_POOLS: Record<string, string[]> = {
  'south indian': [CUISINE_IMAGES.southDosa, CUISINE_IMAGES.southIdli],
  'north indian': [CUISINE_IMAGES.northCurry, CUISINE_IMAGES.heroThali],
  biryani: [CUISINE_IMAGES.biryani, CUISINE_IMAGES.heroThali],
  chinese: [CUISINE_IMAGES.chinese],
  'street food': [CUISINE_IMAGES.streetFood],
  healthy: [CUISINE_IMAGES.healthy],
  desserts: [CUISINE_IMAGES.desserts],
  seafood: [CUISINE_IMAGES.seafood],
};

function hashSeed(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function getCuisineImage(cuisine: string): string {
  const key = cuisine.trim().toLowerCase();
  const pool = CUISINE_IMAGE_POOLS[key];
  if (pool && pool.length > 0) return pool[0];
  if (key.includes('south')) return CUISINE_IMAGES.southIdli;
  if (key.includes('north')) return CUISINE_IMAGES.northCurry;
  if (key.includes('biryani')) return CUISINE_IMAGES.biryani;
  if (key.includes('chinese')) return CUISINE_IMAGES.chinese;
  if (key.includes('street')) return CUISINE_IMAGES.streetFood;
  if (key.includes('healthy')) return CUISINE_IMAGES.healthy;
  if (key.includes('dessert') || key.includes('sweet')) return CUISINE_IMAGES.desserts;
  if (key.includes('sea')) return CUISINE_IMAGES.seafood;
  return CUISINE_IMAGES.heroThali;
}

export function getRestaurantImage(cuisine: string, restaurantId: string): string {
  const key = cuisine.trim().toLowerCase();
  const pool = CUISINE_IMAGE_POOLS[key];
  if (pool && pool.length > 0) {
    const numMatch = restaurantId.match(/\d+/);
    const idx = numMatch ? Number(numMatch[0]) : hashSeed(restaurantId);
    return pool[idx % pool.length];
  }
  return getCuisineImage(cuisine);
}

export function getRestaurantImagePosition(restaurantId: string): string {
  const positions = [
    'object-center',
    'object-[35%_55%]',
    'object-[65%_45%]',
    'object-[50%_62%]',
    'object-[42%_38%]',
  ];
  return positions[hashSeed(restaurantId) % positions.length];
}

export function formatRupees(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function dietLabel(diet: Diet): string {
  if (diet === 'jain') return 'Jain';
  if (diet === 'veg') return 'Vegetarian';
  if (diet === 'eggetarian') return 'Eggetarian';
  return 'Non-veg';
}

