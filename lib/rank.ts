// Dish ranking for the Twiggy catalogue. Pure functions, no database and no model, so it can be measured on its own.

/** Other spellings and Hindi words people use, mapped to the words the menus use. */
const SAME: Record<string, string> = {
  chawal: "rice", anda: "egg", ande: "egg", murgh: "chicken", murg: "chicken", machli: "fish", machhi: "fish",
  jhinga: "prawn", shrimp: "prawn", aaloo: "aloo", alu: "aloo", potato: "aloo", daal: "dal", lentil: "dal", chana: "chole",
  chickpea: "chole", gosht: "mutton", lamb: "rogan", wada: "vada", dosai: "dosa", idly: "idli", golgappa: "pani", puchka: "pani",
  meetha: "desserts", mithai: "desserts", sweet: "desserts", dessert: "desserts", jamoon: "jamun", biriyani: "biryani",
  briyani: "biryani", noodle: "noodles", szechuan: "schezwan", parantha: "paratha",
};

/** Words that carry no information about which dish is wanted. Price, spice, time and diet arrive as filters. */
const FILLER = new Set(("a an the i me my we us want need get give order some something anything any please for of with and or in on to "
  + "food dish dishes meal lunch dinner breakfast snack snacks tonight today now eat nice good best tasty light spicy mild hot cheap cheapest "
  + "quick fast vegetarian jain gluten dairy free no non without under below one two three mujhe kuch khana hai chahiye ek do").split(" "));

const words = (text: string) => text.toLowerCase().match(/[a-z]+|[\u0900-\u0963]+/g) ?? [];

const tokens = (text: string) => words(text)
  .filter((w) => !FILLER.has(w)).map((w) => SAME[w] ?? SAME[w.replace(/s$/, "")] ?? w);

/** "Medu Vada (Large)" and "Medu Vada" are one dish in two sizes. */
export const baseName = (name: string) => name.replace(/\s*\(.*?\)/g, "");

/** True when one slip separates the words: a letter missing, extra, wrong, or two swapped. */
export function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const restA = a.slice(i), restB = b.slice(i);
  return restA.slice(1) === restB.slice(1) || restA.slice(1) === restB || restA === restB.slice(1)
    || (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2));
}

function closeness(word: string, candidates: string[]) {
  if (candidates.includes(word)) return 1;
  const singular = word.replace(/s$/, "");
  if (candidates.some((c) => c.replace(/s$/, "") === singular)) return 1;
  if (word.length >= 4 && candidates.some((c) => c.startsWith(word))) return 0.9;
  return word.length >= 3 && candidates.some((c) => c.length >= 4 && oneSlip(word, c)) ? 0.8 : 0;
}

export type Rankable = { name: string; price: number; rating: number; eta: number; restaurant: string; cuisine: string; restaurantRating: number };
export type Ranked<T> = { item: T; relevance: number; exact: boolean; score: number };

/**
 * Scores every dish for a request.
 * Relevance: how much of the request the dish covers, with rare words counting more ("biryani" tells more than "veg").
 * Score: relevance first, then how good, how soon and how cheap. The weights are judgement, checked by scripts/rank-eval.ts.
 */
export function rank<T extends Rankable>(items: T[], query: string): Ranked<T>[] {
  const wanted = [...new Set(tokens(query))];
  const texts = items.map((d) => ({ name: words(d.name), place: words(`${d.cuisine} ${d.restaurant}`) }));
  const matches = wanted.map((word) => texts.map((t) => Math.max(closeness(word, t.name), 0.7 * closeness(word, t.place))));
  const weights = matches.map((row) => Math.log(1 + items.length / Math.max(1, row.filter(Boolean).length)));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  return items.map((item, i) => {
    const relevance = totalWeight ? matches.reduce((sum, row, w) => sum + row[i] * weights[w], 0) / totalWeight : 1;
    const quality = (0.7 * item.rating + 0.3 * item.restaurantRating - 3) / 2;
    const speed = 1 - Math.min(item.eta, 90) / 90;
    const value = 1 - Math.min(item.price, 700) / 700;
    // asking for "masala dosa" should give that, not the better rated "mysore masala dosa"
    const whole = wanted.length > 0 && words(baseName(item.name)).every((part) => wanted.some((w) => closeness(w, [part])));
    return {
      item, relevance, exact: matches.every((row) => row[i] > 0),
      score: (whole ? 0.5 : 0) + 0.6 * relevance + 0.2 * quality + 0.12 * speed + 0.08 * value,
    };
  }).sort((a, b) => b.score - a.score);
}
