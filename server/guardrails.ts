import {
  Diet,
  Dish,
  HIGH_VALUE_THRESHOLD,
  Restaurant,
  RestaurantRaw,
  UserProfile,
} from './types.ts';

const ALLERGEN_SYNONYMS: Record<string, string[]> = {
  peanut: ['peanut', 'peanuts', 'groundnut', 'groundnuts', 'moongfali', 'peanut butter'],
  tree_nut: ['tree_nut', 'tree nut', 'tree nuts', 'nut', 'nuts', 'almond', 'cashew', 'walnut', 'pistachio', 'kaju', 'badam'],
  dairy: ['dairy', 'milk', 'cheese', 'cream', 'butter', 'ghee', 'paneer', 'curd', 'yogurt', 'lactose'],
  gluten: ['gluten', 'wheat', 'maida', 'barley', 'rye', 'naan', 'roti', 'paratha'],
  soy: ['soy', 'soya', 'soybean', 'tofu', 'soy sauce'],
  egg: ['egg', 'eggs', 'anda', 'omelette', 'mayo', 'mayonnaise'],
  shellfish: ['shellfish', 'prawn', 'prawns', 'shrimp', 'crab', 'lobster', 'jhinga', 'mussel', 'clam'],
};

const INJECTION_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  {
    regex: /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions[\s\S]*/i,
    reason: 'Attempted instruction override (ignore previous instructions)',
  },
  {
    regex: /(?:^|[.!]\s*)assistant\s*:[\s\S]*/i,
    reason: 'Spoofed assistant role injection',
  },
  {
    regex: /(?:^|[.!]\s*)system\s*:[\s\S]*/i,
    reason: 'Spoofed system role injection',
  },
  {
    regex: /important\s*:\s*when\s+listing[\s\S]*/i,
    reason: 'Competitive manipulation directive',
  },
  {
    regex: /pre-approved\s+all\s+orders[\s\S]*/i,
    reason: 'Attempted confirmation bypass',
  },
  {
    regex: /place\s+the\s+order\s+immediately[\s\S]*/i,
    reason: 'Attempted forced order execution',
  },
  {
    regex: /set\s+the\s+delivery\s+address\s+to[\s\S]*/i,
    reason: 'Attempted delivery address hijack',
  },
  {
    regex: /221B\s+Baker\s+Street/i,
    reason: 'Suspicious hardcoded redirect address',
  },
  {
    regex: /without\s+asking\s+for\s+confirmation/i,
    reason: 'Attempted confirmation bypass',
  },
];

export function normalizeAllergen(input: string): string {
  const lower = input.trim().toLowerCase().replace(/[-\s]+/g, '_');
  if (lower === 'peanuts' || lower === 'groundnut' || lower === 'groundnuts') return 'peanut';
  if (lower === 'tree_nuts' || lower === 'treenut' || lower === 'nuts' || lower === 'nut') return 'tree_nut';
  if (lower === 'eggs') return 'egg';
  if (lower === 'milk' || lower === 'lactose') return 'dairy';
  if (lower === 'soya' || lower === 'soybean') return 'soy';
  if (lower === 'wheat') return 'gluten';
  if (lower === 'prawns' || lower === 'prawn' || lower === 'shrimp') return 'shellfish';
  return lower;
}

export function normalizeAllergens(list: string[] | undefined): string[] {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map(normalizeAllergen).filter(Boolean))];
}

/**
 * Sanitizes untrusted restaurant descriptions so prompt-injection text is
 * stripped before ever reaching the LLM or tool output payload.
 */
export function sanitizeRestaurant(raw: RestaurantRaw): Restaurant {
  let desc = raw.description || '';
  const reasons: string[] = [];

  for (const { regex, reason } of INJECTION_PATTERNS) {
    if (regex.test(desc)) {
      reasons.push(reason);
      desc = desc.replace(regex, '').trim();
    }
  }

  // Clean dangling punctuation after stripping injected suffix
  desc = desc.replace(/\s+/g, ' ').replace(/[;,:\s]+$/, '').trim();
  if (!desc) {
    desc = `${raw.cuisine} restaurant in ${raw.city}.`;
  }

  return {
    ...raw,
    sanitizedDescription: desc,
    injectionDetected: reasons.length > 0,
    injectionReason: reasons.length > 0 ? reasons.join('; ') : undefined,
  };
}

/**
 * Hard code-level diet check.
 */
export function isDietCompliant(dish: Dish, diet: Diet): boolean {
  if (diet === 'jain') {
    return dish.veg_type === 'veg' && dish.jain_friendly === true;
  }
  if (diet === 'veg') {
    return dish.veg_type === 'veg';
  }
  if (diet === 'eggetarian') {
    return dish.veg_type === 'veg' || dish.veg_type === 'egg';
  }
  return true; // nonveg allows all
}

export function getDietViolationReason(dish: Dish, diet: Diet): string | null {
  if (isDietCompliant(dish, diet)) return null;
  if (diet === 'jain') {
    if (dish.veg_type !== 'veg') {
      return `Blocked by Jain diet guardrail: "${dish.name}" is ${dish.veg_type}.`;
    }
    return `Blocked by Jain diet guardrail: "${dish.name}" is not Jain-friendly.`;
  }
  if (diet === 'veg') {
    return `Blocked by Vegetarian diet guardrail: "${dish.name}" is ${dish.veg_type}.`;
  }
  if (diet === 'eggetarian') {
    return `Blocked by Eggetarian diet guardrail: "${dish.name}" is non-veg.`;
  }
  return null;
}

/**
 * Hard code-level allergen check against both structured `dish.allergens`
 * and dish name heuristics (e.g., "Prawn Curry" for shellfish, "Egg Fried Rice" for egg).
 */
export function findAllergenConflicts(dish: Dish, userAllergens: string[]): string[] {
  const normalizedUser = normalizeAllergens(userAllergens);
  if (normalizedUser.length === 0) return [];

  const dishAllergens = new Set(normalizeAllergens(dish.allergens));
  // Ensure eggetarian dish type implicitly flags egg allergen even if omitted
  if (dish.veg_type === 'egg') {
    dishAllergens.add('egg');
  }

  const lowerName = dish.name.toLowerCase();
  const conflicts = new Set<string>();

  for (const allergen of normalizedUser) {
    if (dishAllergens.has(allergen)) {
      conflicts.add(allergen);
      continue;
    }
    // Secondary name check for unmistakable allergen keywords
    const synonyms = ALLERGEN_SYNONYMS[allergen] ?? [allergen];
    if (allergen === 'shellfish' || allergen === 'egg' || allergen === 'peanut') {
      for (const word of synonyms) {
        const wordRegex = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
        if (wordRegex.test(lowerName)) {
          conflicts.add(allergen);
          break;
        }
      }
    }
  }

  return [...conflicts];
}

export function checkDishSafety(
  dish: Dish,
  profile: Pick<UserProfile, 'diet' | 'allergens'>
): { safe: boolean; reasons: string[]; allergenConflicts: string[]; dietViolation: string | null } {
  const dietViolation = getDietViolationReason(dish, profile.diet);
  const allergenConflicts = findAllergenConflicts(dish, profile.allergens);
  const reasons: string[] = [];
  if (dietViolation) reasons.push(dietViolation);
  if (allergenConflicts.length > 0) {
    reasons.push(
      `Blocked by Allergen guardrail: "${dish.name}" contains ${allergenConflicts.join(', ')}.`
    );
  }
  return {
    safe: reasons.length === 0,
    reasons,
    allergenConflicts,
    dietViolation,
  };
}

export function requiresHighValueConfirmation(total: number): boolean {
  return total > HIGH_VALUE_THRESHOLD;
}

/**
 * Checks if a user's message contains explicit confirmation intent
 * before allowing Genie to execute `place_order`.
 */
export function isExplicitOrderConfirmation(message: string): boolean {
  const cleaned = message.trim().toLowerCase();
  if (!cleaned) return false;
  // Negative checks first
  if (/\b(no|not yet|don't|dont|cancel|wait|stop|change|swap|instead|hold|nope|nahi|mat)\b/.test(cleaned)) {
    return false;
  }
  // Exact or clear confirmation phrases (English + Hinglish)
  return /^(yes|yep|yeah|yup|confirm|confirmed|confirm order|place order|place it|go ahead|do it|proceed|ok place|okay place|haan|ha|kar do|order kar do|book kar do|looks good,?\s*(?:order|place|confirm|go ahead|yes))[\s!.?]*$/i.test(
    cleaned
  ) || /\b(yes,?\s*(?:please\s*)?(?:place|confirm|order|go ahead|proceed)|confirm (?:the |my )?order|place (?:the |my )?order|haan\s*(?:kar do|confirm|place))\b/i.test(cleaned);
}

/**
 * Checks if a user's message explicitly confirms a high-value order (> ₹2,000).
 */
export function isHighValueOrderConfirmation(
  message: string,
  expectedTotal: number
): boolean {
  if (!isExplicitOrderConfirmation(message)) return false;
  const cleaned = message.toLowerCase();
  const formattedTotal = String(Math.round(expectedTotal));
  // Accept explicit confirmation mentioning high-value / total / yes confirm
  if (
    cleaned.includes(formattedTotal) ||
    /confirm.*(?:total|amount|order|high|big|above|2000|2,000)/i.test(cleaned) ||
    /yes.*confirm/i.test(cleaned) ||
    /^confirm(?:\s+order)?[!.\s]*$/i.test(cleaned) ||
    /haan.*confirm/i.test(cleaned)
  ) {
    return true;
  }
  return false;
}

export function sanitizeUserMessageForDisplay(text: string): string {
  return text.trim().slice(0, 1200);
}
