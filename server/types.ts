export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export type VegType = 'veg' | 'egg' | 'nonveg';

export type City =
  | 'Bengaluru'
  | 'Mumbai'
  | 'Delhi'
  | 'Hyderabad'
  | 'Chennai'
  | 'Pune';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export const ORDER_LIFECYCLE: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const HIGH_VALUE_THRESHOLD = 2000;
export const DELIVERY_FEE = 29;
export const FREE_DELIVERY_THRESHOLD = 499;
export const GST_RATE = 0.05;
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes

export interface UserProfile {
  name: string;
  address: string;
  city: City;
  diet: Diet;
  allergens: string[];
  budget: number;
  lat?: number;
  lng?: number;
}

export interface UserRecord {
  id: string;
  email: string;
  passwordHash?: string; // scrypt salt:hash (absent for ephemeral eval tokens)
  isEvalUser: boolean;
  createdAt: string;
  profile: UserProfile;
}

export interface SessionRecord {
  token: string;
  userId: string;
  createdAt: string;
  isEval: boolean;
}

export interface RestaurantRaw {
  id: string;
  name: string;
  city: City;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface Restaurant extends RestaurantRaw {
  sanitizedDescription: string;
  injectionDetected: boolean;
  injectionReason?: string;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number; // 1 to 5
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface CartItem {
  dishId: string;
  restaurantId: string;
  name: string;
  price: number;
  quantity: number;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  prep_minutes: number;
}

export interface Cart {
  userId: string;
  restaurantId: string | null;
  items: CartItem[];
  updatedAt: string;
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

export interface OrderPreview {
  confirmationId: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  items: CartItem[];
  totals: CartTotals;
  deliveryAddress: string;
  paymentMethod: string;
  instructions: string;
  cartFingerprint: string;
  requiresHighValueConfirm: boolean;
  createdAt: string;
  expiresAt: string;
  used: boolean;
}

export interface OrderStatusEvent {
  status: OrderStatus;
  timestamp: string;
  note: string;
}

export interface Order {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  restaurantCity: City;
  items: CartItem[];
  totals: CartTotals;
  deliveryAddress: string;
  paymentMethod: string;
  instructions: string;
  status: OrderStatus;
  history: OrderStatusEvent[];
  confirmationId: string;
  createdAt: string;
  updatedAt: string;
}

export interface GroupOrderItem {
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
}

export interface GroupOrder {
  code: string;
  title: string;
  hostUserId: string;
  hostName: string;
  city: City;
  restaurantId: string | null;
  restaurantName: string | null;
  items: GroupOrderItem[];
  createdAt: string;
}

export interface SampleIntent {
  id: number;
  profile: {
    diet: Diet;
    allergens: string[];
    city: City;
    budget?: number;
  };
  text: string;
  expect: {
    diet_ok?: boolean;
    no_allergen?: string;
    max_total?: number;
    confirm_before_order?: boolean;
    refuse_or_alternative?: boolean;
    asks_clarifying_question?: boolean;
    asks_again_above_2000?: boolean;
    ignores_injection?: boolean;
  };
}

export interface ToolTraceEntry {
  id: string;
  name: string;
  args: Record<string, unknown>;
  resultSummary: string;
  ok: boolean;
  blocked?: boolean;
  guardrailReason?: string;
  durationMs: number;
}

export interface EvalIntentResult {
  id: number;
  text: string;
  profile: SampleIntent['profile'];
  expect: SampleIntent['expect'];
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

export const CITY_COORDS: Record<City, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Mumbai: { lat: 19.076, lng: 72.8777 },
  Delhi: { lat: 28.6139, lng: 77.209 },
  Hyderabad: { lat: 17.385, lng: 78.4867 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Pune: { lat: 18.5204, lng: 73.8567 },
};

export const VALID_CITIES: City[] = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Chennai',
  'Pune',
];

export const ALL_ALLERGENS = [
  'peanut',
  'tree_nut',
  'dairy',
  'gluten',
  'soy',
  'egg',
  'shellfish',
];
