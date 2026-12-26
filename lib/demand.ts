// Scores the two models trained offline in ml/. Neither can make a dish orderable; they only help choose between safe ones.
// Demand (Swiggy listings): how likely a place like this is to be busy. A gentle hint about a city's habits. It knows nothing about dishes, times of day or this user.
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Tree = number | [feature: number, threshold: number, atMost: Tree, above: Tree];
type Model = { version: string; features: string[]; trees: Tree[]; checks: { city: string; cuisine: string; price_rank: number; busy: number }[] };

const read = (file: string) => JSON.parse(readFileSync(join(process.cwd(), "data", file), "utf8"));
let demand: Model | undefined;
export const demandModel = () => (demand ??= read("demand-model.json") as Model);

type PriceModel = { intercept: number; weights: Record<string, number>; checks: { dish: string; city: string; price_band: number; fair: number }[] };
let prices: PriceModel | undefined;
export const priceModel = () => (prices ??= read("price-model.json") as PriceModel);

/** What this dish usually costs in this city at a place in this price band, learned by ml/price.py from the contest's dishes. Null for a dish it has not seen. */
export function fairPrice(dish: string, city: string, band: number) {
  const { intercept, weights } = priceModel();
  const parts = [weights[`dish_${dish}`], weights[`city_${city}`], weights[`price_band_${band}`]];
  return parts.some((w) => w === undefined) ? null : Math.exp(parts.reduce((sum, w) => sum + w, intercept));
}

function walk(tree: Tree, x: number[]): number {
  while (typeof tree !== "number") tree = x[tree[0]] <= tree[1] ? tree[2] : tree[3];
  return tree;
}

/** Chance from 0 to 1. `priceRank` is where the price sits in the city: 0 cheapest, 1 dearest. */
export function busyChance(city: string, cuisine: string, priceRank: number) {
  const { features, trees } = demandModel();
  const x = features.map((f) => (f === "price_rank" ? priceRank : Number(f === `city=${city}` || f === `cuisine=${cuisine}`)));
  return 1 / (1 + Math.exp(-trees.reduce<number>((sum, tree) => sum + walk(tree, x), 0)));
}
