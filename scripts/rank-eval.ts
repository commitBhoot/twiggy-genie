// Measures the dish search on the real dataset, against the plain "every word must appear" search it replaced.
// No model, no server: node scripts/rank-eval.ts
import { readFileSync } from "node:fs";
import { baseName, rank, type Rankable } from "../lib/rank.ts";

const read = (name: string) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const restaurants = new Map<string, any>(read("restaurants").map((r: any) => [r.id, r]));
const byCity = new Map<string, Rankable[]>();
for (const d of read("dishes")) {
  const r = restaurants.get(d.restaurant_id);
  if (!r.is_open) continue;
  if (!byCity.has(r.city)) byCity.set(r.city, []);
  byCity.get(r.city)!.push({ name: d.name, price: d.price, rating: d.rating, eta: d.prep_minutes + 15, restaurant: r.name, cuisine: r.cuisine, restaurantRating: r.rating });
}
const everyDish = [...new Set([...byCity.values()].flat().map((d) => baseName(d.name)))];

const before = (items: Rankable[], query: string) => {
  const wanted = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = items.filter((d) => wanted.every((w) => `${d.name} ${d.restaurant} ${d.cuisine}`.toLowerCase().includes(w)));
  return { top: hits.sort((a, b) => b.rating - a.rating)[0], exact: hits.length > 0 };
};
const after = (items: Rankable[], query: string) => {
  const [best] = rank(items, query);
  return { top: best.relevance > 0 ? best.item : undefined, exact: best.exact };
};

const typo = (name: string) => {
  const longest = name.split(" ").sort((a, b) => b.length - a.length)[0];
  const cut = Math.floor(longest.length / 2);
  return name.replace(longest, longest.slice(0, cut) + longest.slice(cut + 1));
};
const said: [string, RegExp][] = [
  ["murgh biryani", /chicken biryani/i], ["anda biryani", /egg biryani/i], ["golgappa", /pani puri/i], ["aloo parantha", /aloo paratha/i],
  ["machli fry", /fish fry/i], ["jhinga curry", /prawn curry/i], ["meetha kuch", /./], ["biriyani", /biryani/i], ["dosas", /dosa/i],
  ["szechuan rice", /schezwan fried rice/i], ["daal makhani", /dal makhani/i], ["mujhe vada pav chahiye", /vada pav/i], ["noodle", /noodles/i],
];

type Search = (items: Rankable[], query: string) => { top?: Rankable; exact: boolean };
const score = (search: Search) => {
  const tally: Record<string, [number, number]> = {};
  const count = (kind: string, ok: boolean) => { const t = (tally[kind] ??= [0, 0]); t[0] += Number(ok); t[1]++; };
  for (const items of byCity.values()) {
    const sold = new Set(items.map((d) => baseName(d.name)));
    for (const dish of everyDish) {
      if (sold.has(dish)) {
        count("Exact name", baseName(search(items, dish).top?.name ?? "") === dish);
        count("In a sentence", baseName(search(items, `I want some ${dish} please`).top?.name ?? "") === dish);
        count("One typo", baseName(search(items, typo(dish)).top?.name ?? "") === dish);
      } else {
        const { top, exact } = search(items, dish);
        count("Not sold here: says so", !exact);
        const related = (d: Rankable) => dish.toLowerCase().split(" ").some((w) => d.name.toLowerCase().split(" ").includes(w));
        if (items.some(related)) count("Not sold here: offers a related dish", Boolean(top && related(top)));
      }
    }
    for (const [query, wanted] of said) {
      const right = (d: Rankable) => (query === "meetha kuch" ? d.cuisine === "Desserts" : wanted.test(d.name));
      if (items.some(right)) { const { top } = search(items, query); count("Hindi and other spellings", Boolean(top && right(top))); }
    }
  }
  return tally;
};
const [old, now] = [score(before), score(after)];
console.log("| Search for | Cases | Before | Now |\n|---|---|---|---|");
for (const kind of Object.keys(now)) {
  const show = ([ok, all]: [number, number]) => `${Math.round((100 * ok) / all)}%`;
  console.log(`| ${kind} | ${now[kind][1]} | ${show(old[kind])} | ${show(now[kind])} |`);
}
const exact = now["Exact name"];
process.exitCode = exact[0] === exact[1] ? 0 : 1;
