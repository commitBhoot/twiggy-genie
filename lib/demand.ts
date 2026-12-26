// Scores the demand model trained by ml/train.py on Swiggy listings: how likely a place like this is to be busy.
// A gentle hint about a city's habits. It knows nothing about dishes, times of day or this user.
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Tree = number | [feature: number, threshold: number, atMost: Tree, above: Tree];
type Model = { version: string; features: string[]; trees: Tree[]; checks: { city: string; cuisine: string; price_rank: number; busy: number }[] };

let loaded: Model | undefined;
export const demandModel = () => (loaded ??= JSON.parse(readFileSync(join(process.cwd(), "data", "demand-model.json"), "utf8")) as Model);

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
