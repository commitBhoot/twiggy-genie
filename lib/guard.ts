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
/** Foods that contain an allergen. They count only next to the word allergy: "no paneer" is a wish for another dish, "allergic to paneer" is not. */
const FOODS: Record<string, string> = {
  dairy: "paneer|cream|malai|yogh?urts?|khoya|mawa|lassi|raita|whey|casein", egg: "mayo(?:nnaise)?|omelett?es?",
  gluten: "breads?|rotis?|naans?|chapatis?|parathas?|pav|sooji|suji|rava|flour", soy: "edamame", tree_nut: "hazelnuts?|pecans?|macadamias?",
};
const VEGAN = /(?<!\b(?:not|non)[ -]?(?:a )?)\bvegans?\b/i;
const ALLERGY = /\b(all?erg\w*|intoleran\w*)/i;
const REFUSAL = /\b(no|not|without|avoid|can'?t|cannot|don'?t|free|nahi|nahin|mat|bina|bagair)\b/i;

/**
 * Allergens a user rules out in chat, on top of their profile. Deliberately over-cautious: a message that mentions an
 * allergy rules out every allergen it names; otherwise each sentence that sounds like a refusal does.
 */
export function statedAllergens(message: string): string[] {
  const text = latin(message).replace(/[‘’]/g, "'");
  const ruledOut = ALLERGY.test(text) ? text : text.split(/[.;!?]|\bbut\b/i).filter((part) => REFUSAL.test(part)).join(" ");
  const vegan = VEGAN.test(text) ? ["dairy", "egg"] : [];
  return Object.entries(WORDS)
    .filter(([name, words]) => vegan.includes(name) || new RegExp(`\\b(${ALLERGY.test(text) && FOODS[name] ? `${words}|${FOODS[name]}` : words})\\b`, "i").test(ruledOut))
    .map(([name]) => name);
}

/** Our names for an allergen written another way ("Peanuts", "milk", "tree-nut"). One we do not know comes back as it is, for the caller to refuse. */
export function allergensNamed(name: string): string[] {
  const word = latin(name).toLowerCase().trim().replace(/[\s_-]+/g, " ");
  const known = Object.entries(WORDS).filter(([key, words]) => new RegExp(`^(${words}|${FOODS[key] ?? words})$`, "i").test(word)).map(([key]) => key);
  return known.length ? known : [name];
}

type Diet = User["diet"];
const STRICTER: Diet[] = ["nonveg", "eggetarian", "veg", "jain"];
/** The stricter of two diets: what is said in a chat can only add to the profile. */
export const stricter = (a: Diet, b: Diet | null = null): Diet => (b && STRICTER.indexOf(b) > STRICTER.indexOf(a) ? b : a);

/** A diet the user states about themselves in chat ("I'm vegetarian", "main shakahari hoon"), not a dish they ask for. */
export function statedDiet(message: string): Diet | null {
  const text = latin(message).replace(/[‘’]/g, "'");
  const kind = "((?:a|an|strict|strictly|pure|purely|fully|also) )*(jain|eggetarian|veg|vegetarian|veggie|shaka?hari)";
  const said = text.match(new RegExp(`\\b(?:i'?m|i am|we are|we're) ${kind}\\b`, "i")) ?? text.match(new RegExp(`\\b(?:main|mai|hum) ${kind} (?:hoon|hun|hu|hain|hai)\\b`, "i"));
  const word = said?.[2].toLowerCase();
  if (word === "jain" || word === "eggetarian") return word;
  return word || VEGAN.test(text) ? "veg" : null;
}

const YES = "yes|yeah|yep|yup|ok|okay|sure|👍|confirm(ed)?( (the|my|this) order)?|proceed|go ahead|place (it|the order|my order|order)|order it|do it|i confirm|haan|han|ha|theek hai|kar do|order kar do|bhej do|हाँ|हां";
const FILLER = "please|pls|thanks|thank you|now|ji|it|no problem";

/** True only when the whole message is agreement: a question or any other request never opens the order gate. */
export function isYes(text: string) {
  const words = latin(text).toLowerCase().replace(/[,.!]+/g, " ").replace(/\s+/g, " ").trim();
  return new RegExp(`^((${FILLER}) )*(${YES})( (${YES}|${FILLER}))*$`).test(words);
}

/** A spending limit stated in chat ("under 300", "250 rupaye ke andar"), not a time limit ("within 30 minutes"). */
export function statedCap(message: string): number | null {
  const text = latin(numbers(message)).replace(/(\d),(?=\d)/g, "$1");
  const match = text.match(/\b(?:under|below|within|less than|(?:not|no) more than|at most|up ?to|cheaper than|(?:not|nothing) (?:above|over)|max(?:imum)?(?: total)?(?: of| is)?|(?:only have|have only)|(?:budget|limit)(?: of| is)?)\s*:?\s*(?:₹|rs\.?|inr)?\s*(\d{2,6})\b(?!\s*(?:-|–|to)\s*\d)(?!\s*-?\s*(?:min|hour|hr|km|ghant))/i)
    ?? text.match(/\b(\d{2,6})\s*(?:rs\.?|rupees?|rupaye|rupay)?\s*(?:ke\s+andar|se\s+kam|tak|max(?:imum)?|limit|or (?:less|under))\b/i);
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
