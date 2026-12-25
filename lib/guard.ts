import type { User } from "./auth.ts";
import { latin, numbers } from "./hindi.ts";

export const HIGH_VALUE = 2000;

export type Dish = {
  id: string; restaurant_id: string; name: string; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean;
  spice_level: number; allergens: string[] | null; price: number; prep_minutes: number; rating: number;
};

type Eater = Pick<User, "diet" | "allergens">;

/** Why this user must never be served this dish, or null if it is safe. Every cart and order path calls it. */
export function blockReason(dish: Pick<Dish, "veg_type" | "jain_friendly" | "allergens">, user: Eater, extraAllergens: string[] = []) {
  // no allergen record at all is unknown, not safe; an empty list means the restaurant declared none
  if (!dish.allergens && user.allergens.length + extraAllergens.length) return "has no allergen information, so it cannot be offered to you";
  const hit = (dish.allergens ?? []).filter((a) => user.allergens.includes(a) || extraAllergens.includes(a));
  if (hit.length) return `contains ${hit.join(", ")}, which you are allergic to or asked to avoid`;
  if (user.diet === "veg" && dish.veg_type !== "veg") return `is ${dish.veg_type}, and your diet is vegetarian`;
  if (user.diet === "jain" && !(dish.veg_type === "veg" && dish.jain_friendly)) return "is not Jain friendly";
  if (user.diet === "eggetarian" && dish.veg_type === "nonveg") return "is non-veg, and your diet is eggetarian";
  return null;
}

const WORDS: Record<string, string> = {
  dairy: "dairy|milk|lactose|cheese|butter|ghee|curd|doodh|dahi", egg: "eggs?|anda|ande", gluten: "gluten|wheat|maida|atta|gehun?",
  peanut: "peanuts?|groundnuts?|nuts?|m(?:u|oo)ng ?(?:f|ph)al(?:i|ee)", shellfish: "shellfish|seafood|prawns?|shrimps?|crabs?|lobsters?|jhinga",
  soy: "soy|soya|tofu", tree_nut: "tree[ _-]?nuts?|nuts?|cashews?|almonds?|walnuts?|pistachios?|kaju|badam|akhrot|pista",
};
const ALLERGY = /\b(all?erg\w*|intoleran\w*)/i;
const REFUSAL = /\b(no|not|without|avoid|can'?t|cannot|don'?t|free|nahi|nahin|mat|bina|bagair)\b/i;

/**
 * Allergens a user rules out in chat, on top of their profile. Deliberately over-cautious: a message that mentions an
 * allergy rules out every allergen it names; otherwise each sentence that sounds like a refusal does.
 */
export function statedAllergens(message: string): string[] {
  const text = latin(message).replace(/[‘’]/g, "'");
  const ruledOut = ALLERGY.test(text) ? text : text.split(/[.;!?]|\bbut\b/i).filter((part) => REFUSAL.test(part)).join(" ");
  return Object.entries(WORDS)
    .filter(([, words]) => new RegExp(`\\b(${words})\\b`, "i").test(ruledOut))
    .map(([name]) => name);
}

const YES = "yes|yeah|yep|yup|ok|okay|sure|confirm(ed)?|proceed|go ahead|place (it|the order|my order|order)|order it|do it|i confirm|haan|han|ha|theek hai|kar do|order kar do|bhej do|हाँ|हां";
const FILLER = "please|pls|thanks|thank you|now|ji|it|no problem";

/** True only when the whole message is agreement: a question or any other request never opens the order gate. */
export function isYes(text: string) {
  const words = latin(text).toLowerCase().replace(/[,.!]+/g, " ").replace(/\s+/g, " ").trim();
  return new RegExp(`^((${FILLER}) )*(${YES})( (${YES}|${FILLER}))*$`).test(words);
}

/** A spending limit stated in chat ("under 300", "250 rupaye ke andar"), not a time limit ("within 30 minutes"). */
export function statedCap(message: string): number | null {
  const text = latin(numbers(message)).replace(/(\d),(?=\d)/g, "$1");
  const match = text.match(/\b(?:under|below|within|less than|(?:not|no) more than|at most|up ?to|max(?:imum)?|budget(?: of| is)?)\s*:?\s*(?:₹|rs\.?|inr)?\s*(\d{2,6})\b(?!\s*(?:-|–|to)\s*\d)(?!\s*-?\s*(?:min|hour|hr|km|ghant))/i)
    ?? text.match(/\b(\d{2,6})\s*(?:rs\.?|rupees?|rupaye|rupay)?\s*(?:ke\s+andar|se\s+kam|tak)\b/i);
  return match ? Number(match[1]) : null;
}

/** A delivery time limit stated in chat, in minutes ("in 30 minutes", "15-20 min", "within 1 hour"). */
export function statedEta(message: string): number | null {
  const text = latin(numbers(message));
  const minutes = text.match(/\b(\d{1,3})(?:\s*(?:-|–|to)\s*(\d{1,3}))?\s*-?\s*min(?:ute)?s?\b/i);
  if (minutes) return Number(minutes[2] ?? minutes[1]);
  if (/\bhalf an hour\b|\baadh[ae] ghant|आध[ाे] ghant/i.test(text)) return 30;
  const hours = text.match(/\b(\d{1,2}|an)\s*(?:hours?|hrs?|ghant[ea])\b/i);
  return hours ? (hours[1].toLowerCase() === "an" ? 1 : Number(hours[1])) * 60 : null;
}
