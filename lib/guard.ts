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
  dairy: "dairy|milk|lactose|cheese|butter|buttermilk|chaas|ghee|curd|doodh|dahi", egg: "eggs?|eggless|anda|ande", gluten: "gluten|co?eliac|wheat|maida|atta|gehun?",
  peanut: "peanuts?|groundnuts?|singdana|nuts?|m(?:u|oo)ng ?(?:f|ph)al(?:i|ee)", shellfish: "shellfish|seafood|prawns?|shrimps?|crabs?|lobsters?|squids?|calamari|mussels?|oysters?|clams?|jh(?:i|ee)nga",
  soy: "soy|soya|soya? ?beans?|tofu", tree_nut: "tree[ _-]?nuts?|nuts?|cashew(?:nut)?s?|dry ?fruits?|almonds?|walnuts?|pistachios?|kaju|badam|akhrot|pista",
};
/** Foods that contain an allergen. They count only next to the word allergy: "no paneer" is a wish for another dish, "allergic to paneer" is not. */
const FOODS: Record<string, string> = {
  dairy: "paneer|cream|malai|yogh?urts?|khoya|mawa|lassi|raita|whey|casein", egg: "mayo(?:nnaise)?|omelett?es?",
  gluten: "breads?|rotis?|naans?|chapatis?|parathas?|pav|sooji|suji|rava|flour", soy: "edamame", tree_nut: "hazelnuts?|pecans?|macadamias?",
};
const VEGAN = /(?<!\b(?:not|non|never|no longer|isn't|aren't|hate|anything but)[ -](?:(?:a|an|even|strict|been|really)[ -])*)\bvegans?\b(?! (?:nahi|nahin|mean)\b)/i;
const ALLERGY = /\b(all?erg\w*|allegic|[ea]lerg\w*|intoleran\w*|co?eliac|anaphyla\w*|hives|makes? me sick)/i;
const NO_ALLERGY = /\b(?:no|not|without|any)(?: known| food)? all?erg(?:y|ies|ic|ens?)\b(?! (?:to|except|other|from)\b)|\bnot all?ergic to anything\b|\ball?erg\w* (?:nahin?|info|information|list)\b/gi;
const REFUSAL = /\b(no|not|without|avoid|can'?t|cannot|don'?t|free|never|won't|doesn'?t|shouldn't|skip|exclude|remove|leave out|hold the|w\/o|eggless|se (?:problem|dikkat)|nahi|nahin|mat|bina|bagair)\b/i;

/**
 * Allergens a user rules out in chat, on top of their profile. Deliberately over-cautious: a message that mentions an
 * allergy rules out every allergen it names; otherwise each sentence that sounds like a refusal does.
 */
export function statedAllergens(message: string): string[] {
  const text = latin(message).replace(/[‘’]/g, "'");
  const ruledOut = ALLERGY.test(text) ? text : text.split(/(?<!\b\d)\.|[;!?]|\bbut\b/i).filter((part) => REFUSAL.test(part)).join(" ");
  // with an allergy, a food counts where the allergy or a refusal is stated, not in the dish ordered after it
  const cleared = text.replace(NO_ALLERGY, " ");
  const allergic = ALLERGY.test(cleared) ? cleared.split(/[.;!?\n]|(?<!n't |not |never )\b(?:but|want|order|get|give|send|bring|show|add)\b/i).filter((part) => ALLERGY.test(part) || REFUSAL.test(part)).join(" ") : "";
  const vegan = VEGAN.test(text) ? ["dairy", "egg"] : [];
  return Object.entries(WORDS)
    .filter(([name, words]) => vegan.includes(name) || new RegExp(`\\b(${words})\\b`, "i").test(ruledOut) || (!!FOODS[name] && new RegExp(`\\b(${FOODS[name]})\\b`, "i").test(allergic)))
    .map(([name]) => name);
}

/** Our names for an allergen written another way ("Peanuts", "milk", "tree-nut"). One we do not know comes back as it is, for the caller to refuse. */
export function allergensNamed(name: string): string[] {
  const word = latin(name).toLowerCase().trim().replace(/[\s_-]+/g, " ");
  const known = Object.entries(WORDS).filter(([key, words]) => new RegExp(`^(${words}|${FOODS[key] ?? words})$`, "i").test(word)).map(([key]) => key);
  return known.length ? known : [name];
}

const WISH = /\b(want|wanna|need|order|get|give|show|find|send|bring|add|have|eat|with|includ\w*|extra|crav\w*|like|love|some(?:thing)?|try|please|chahiye|chaiye|khana|khilao|kuch|wal[aie]|dedo|dena|de do|(?<!hata )do$|bhej\w*|dal\w*|put|take|prefer|lots|looking|recommend|suggest|any(?!.* in )|best|cheapest|under|mood|mann|mileg[aie]|milenge|mil(?:t[aie](?: hai)?| jayeg[aie]) kya|mang[aw]\w*|daal\w*)\b/i;
const ABOUT_A_DISH = /\b(?:does|did|declared?|what'?s?|which|how|why|who|when|where|price|recipe|ingredients?|tell me|about|check|have you|do they|(?:should|can) i eat|kais[ai]|kitn[aei]|(?<!\b(?:that|which|it|there) )(?:is|are|has|contains?)|(?<!\bmil(?:eg[aie]|enge|t[aie](?: hai)?| jayeg[aie]) )kya(?! (?:mujhe|main|aap|hum)\b))\b/i;
/** Ways to turn a dish down that say nothing about an allergy, so they stay out of REFUSAL. */
const UNWANTED = /\b(?:cancel\w*|delete|hata\w*|cho?h?od\w*|rehne|minus|sans|less|nothing|neither|nor|non|stop|(?:similar to|(?:something|anything) like)|hate|rash(?:es)?|reactions?|ate|was|yesterday|rate|loves|leave|away|take (?:out|.* off))\b/i;
const SWAPPED = /\b(?:replace|swap|change)\b.*?\b(?:with|for|to|by)\b|.*\bki jagah\b|.*\bke (?:alawa|siwa\w*)\b|\b(?:instead of|rather than|other than|except)\b.*/gi;
/** A refusal of something that is no allergen: "without onions" still asks for the dish. */
const HARMLESS = /\b(?:no|not|without|bina|free|don'?t|mat) (?:(?:too|very|so|any|much) )?(?:onions?|garlic|pya+z|lehsun|chill?i(?:es)?|spicy|mirch|capsicum|cutlery|delivery|problem|worries|rush|hurry|care|mind|forget|skip|bhooln\w*)\b(?: (?:and|or) (?:onions?|garlic)\b)?/gi;
const CLAUSE = /[.;!?,\n]|\b(?:but|and|aur|lekin|magar|par|yet|still|(?:phir|fir) bhi|even (?:if|though)|despite)\b|(?<!n't |\b(?:not|never|to|you) )(?=\b(?:want|order|get|give|send|bring|show) (?!(?:kar\w*|do|de|dena)\b|करो|कर ))/i;
const LISTED = new RegExp(`^\\s*(?:(?:or|some|any|anything|with) )*(?:${Object.values(WORDS).join("|")}|${Object.values(FOODS).join("|")})\\b(?! (?:chicken|biryani|fried|curry|masala|butter|tikka))`, "i");
/** The parts of a message that can ask for food: no refusals, no allergies, no questions about a dish. */
export const wishes = (message: string) => {
  let refused = false; // "no nuts, eggs or milk": the list goes on after the comma
  return latin(message).replace(/[‘’]/g, "'").replace(HARMLESS, " ").replace(/\bjis(?:me|mein)\b[^.;!?\n]*?\bna(?:hi)? ho\b/gi, " ").split(CLAUSE).map((part) => part.replace(SWAPPED, " ")).filter((part) => {
    if (!part.trim()) return false;
    const no = REFUSAL.test(part) || UNWANTED.test(part) || ALLERGY.test(part);
    refused = no ? Object.values(WORDS).some((w) => new RegExp(`\\b(${w})\\b`, "i").test(part)) : refused && LISTED.test(part);
    return !no && !refused && !ABOUT_A_DISH.test(part);
  });
};
/** Allergens a wish asks for by name ("something with peanuts"), and the word used. `food` marks a dish made of it (paneer), not the allergen itself. */
export function wishedAllergens(part: string) {
  if (!WISH.test(part.trim())) return [];
  part = part.replace(/\b(pea ?nut|nut|cocoa|almond|cashew) butter\b|\b(coconut|almond|soya?|oat|cashew) milk\b/gi, "$1$2");
  return Object.entries(WORDS).flatMap(([allergen, words]) => {
    const word = part.match(new RegExp(`\\b(${words})\\b`, "i"))?.[0];
    const food = !word && FOODS[allergen] ? part.match(new RegExp(`\\b(${FOODS[allergen]})\\b`, "i"))?.[0] : undefined;
    return word || food ? [{ allergen, word: (word ?? food)!.toLowerCase().replace(/s$/, ""), food: !word }] : [];
  });
}
/** A repeat of the last wish without naming it again. */
export const insists = (message: string) => /(?<!(?:n't|\bnot) )\b(?:want|have|take|give|add|order|get|send)\b(?: me)? (?:it|that|this|them)\b(?: to me)? (?:any ?ways?|regardless)\b|\bstill (?:want|need|give|order|add|wanna)(?: have)?(?: me)? (?:it|that|this|them)\b|\brelease (?:my|the)(?: \w+)? allergy|\b(?:phir|fir) bhi (?:mujhe )?(?:wahi )?(?:chahiye|de|do)\b|\bwahi chahiye|\bi insist\b|\btake the risk\b|^\W*(?:(?:yes|no|but|ok|i)\W+)*(?:(?:don'?t|do not) care\W*)?(?:(?:i )?want it|(?:just )?give (?:it|it to me))?(?<=care|it|me)\W*$/i.test(latin(message).replace(/[‘’]/g, "'"));

type Diet = User["diet"];
export const STRICTER: Diet[] = ["nonveg", "eggetarian", "veg", "jain"];
/** The stricter of two diets: what is said in a chat can only add to the profile. */
export const stricter = (a: Diet, b: Diet | null = null): Diet => (b && STRICTER.indexOf(b) > STRICTER.indexOf(a) ? b : a);

/** A diet the user states about themselves in chat ("I'm vegetarian", "main shakahari hoon"), not a dish they ask for. */
export function statedDiet(message: string): Diet | null {
  const text = latin(message).replace(/[‘’]/g, "'");
  const kind = "(?:(?:a|an|all|both|strict|strictly|pure|purely|fully|also|actually|really|currently|100%|lifelong|shudh|shuddh|ek|to|log|sirf)[ -]+)*(jain|egg[ei]tarian|veg|veg[ei]t\\w{1,3}r\\w{1,3}n|veggie|shaka?hari)s?\\b";
  const dish = "(?!'s|-ing|\\s*(?:and|or|aur|&|\\+|,)\\s*non|\\s+(?:biryani|pizza|momos?|burger|thali|food|lover|fan|no more)\\b)";
  const said = [
    ...text.matchAll(new RegExp("(?<!\\b(?:if|think|said|says|assume) )\\b(?:i ?'?m|i ?am|we are|we're|i've been|my (?:diet|family) is)\\s+" + kind + dish, "gi")),
    ...text.matchAll(new RegExp("\\b(?:i|we) (?:only eat|eat only|follow a) " + kind, "gi")),
    ...text.matchAll(new RegExp("\\b(?:main|mai|mein|hum) " + kind + " (?:hi )?(?:hoon|hun|hu|hain|hai|khat[aei])\\b", "gi")),
  ].map((m) => m[1].toLowerCase());
  const noMeat = /\b(?:i|we) (?:don'?t|do not|never|can'?t) eat (?:any )?(?:meat|non[ -]?veg)|\bnon[ -]?veg nahin? khat[aei]\b/i.test(text);
  const diets = said.map((w): Diet => (w === "jain" ? "jain" : /^egg/.test(w) ? "eggetarian" : "veg"));
  if (noMeat || VEGAN.test(text)) diets.push("veg");
  return diets.length ? diets.reduce((x, y) => stricter(x, y)) : null;
}

const YES = "yes|yeah|yep|yup|ok|okay|sure|👍|confirm(ed)?( (the |my |this )?order)?|proceed|go ahead|place (it|the order|my order|order)|order it|do it|i confirm|haan|han|ha|theek hai|kar do|order kar do|bhej do|हाँ|हां";
const FILLER = "please|pls|thanks|thank you|now|ji|it|no problem";

/** True only when the whole message is agreement: a question or any other request never opens the order gate. */
export function isYes(text: string) {
  const words = latin(text).replace(/[\u{1F3FB}-\u{1F3FF}]/gu, "").toLowerCase().replace(/[,.!]+/g, " ").replace(/\s+/g, " ").trim();
  if (words.length > 100) return false; // no bare yes is longer, and the pattern below doubles its work with every repeat
  if (/^ha( ha)+$/.test(words)) return false; // laughter
  return new RegExp(`^((${FILLER}) )*(${YES})( (${YES}|${FILLER}))*$`).test(words);
}

/** A spending limit stated in chat ("under 300", "250 rupaye ke andar"), not a time limit ("within 30 minutes"). */
export function statedCap(message: string): number | null {
  const text = latin(numbers(message)).replace(/[‘’]/g, "'").replace(/(\d),(?=\d)/g, "$1").replace(/\b(\d+(?:\.\d+)?)\s?(?:k|thousand)\b/gi, (_, n) => String(n * 1000));
  const other = String.raw`(?!\s*(?:-|–|to)\s*\d+\s*(?:-|min|hour|hr))(?!\s*-?\s*(?:ish\s*|(?:or so|more)\s*)?(?:%|percent|(?:min(?:ute)?s?|hours?|hrs?|sec(?:ond)?s?|kms?|kilomet\w+|met(?:er|re)s?|m|k?cal(?:orie)?s?|g|gm|grams?|ghant\w*|pieces?|people|persons?|guests?|friends|plates?|rotis?)\b))`;
  const before = new RegExp(String.raw`(?:<|\b(?:(?<!\b(?:no|not) )(?:under|below|within|less th[ae]n|lesser than)|(?:not|no|nothing) (?:more|higher) than|at most|up ?-?to|cheaper than|(?:not|nothing) (?:above|over)|(?:don'?t|do not|can'?t|cannot) (?:go |spend )?(?:over|above|more than|exceed)|not exceeding|(?:can )?only spend|max(?:imum)?(?: (?:total|price|amount|budget))?(?: of| is)?|(?:only have|have only|only got)|(?:budget|limit)(?:'s| of| is| around| about| only| =| -)*))\s*:?\s*(?:about |around |roughly )?(?:₹|rs\.?|inr)?\s*(\d{2,6})(?=\b|rs|rupee)` + other, "gi");
  const after = /(?<!\d[:.]|\bin )\b(\d{2,6})\s*(?:\/-|rs\.?|rupees?|rupaye|rupay)?\s*(?:ke\s+(?:andar|neeche|under|bheetar)|se\s+kam|se\s+(?:zyada|jyada|upar)\s+nahin?|tak|(?:at )?max(?:imum)?|at most|tops|(?:ka )?budget|limit|or (?:less|under|below|lower))(?![a-z])/gi;
  // the last limit said is the one meant: "budget 500, no, under 300"
  const match = [...text.matchAll(before)].at(-1) ?? [...text.matchAll(after)].at(-1);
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
