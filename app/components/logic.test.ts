// node --test app/components/logic.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import dishes from "../../data/dishes.json" with { type: "json" };
import { allergensNamed } from "../../lib/guard.ts";
import { about } from "./about.ts";
import { clock, describeStep, foundDishes, mergeOrders, sameCart, turnsFrom } from "./logic.ts";
import type { Cart, Order } from "./types.ts";

const dish = (dish_id: string) => ({ dish_id, name: dish_id, price: 100 });
const cart = (total: number, ...items: [string, number][]) =>
  ({ total, items: items.map(([dish_id, quantity]) => ({ dish_id, quantity, price: 100 })) }) as Cart;
const order = (order_id: string, status: string, placed_at: string) => ({ order_id, status, placed_at }) as Order;

test("an approval only matches the exact cart", () => {
  assert.ok(sameCart(cart(300, ["a", 1], ["b", 2]), cart(300, ["b", 2], ["a", 1])));
  assert.ok(!sameCart(cart(300, ["a", 1], ["b", 2]), cart(300, ["a", 2], ["b", 1])));
  assert.ok(!sameCart(cart(300, ["a", 1]), cart(320, ["a", 1])));
});

test("steps read as plain words, never JSON", () => {
  const search = { name: "search_restaurants", args: { query: "dosa", max_price: 300 } };
  assert.equal(describeStep(search, false), "Searching dosa under ₹300");
  assert.equal(describeStep({ ...search, ok: true, data: { results: [{ match_count: 3 }, { match_count: 1 }] } }, true), "Searched dosa under ₹300, 4 found");
  assert.equal(describeStep({ ...search, ok: true, data: { results: [] } }, true), "Searched dosa under ₹300, nothing matched");
  assert.equal(describeStep({ name: "add_to_cart", args: {}, ok: false, result: '{"x":1}' }, true), "Stopped: Adding 1 × a dish was refused");
  assert.equal(describeStep({ name: "place_order", args: {}, ok: false, result: "Call preview_order first" }, true), "Order held back: it did not pass the approval check");
});

test("dish cards lead with each restaurant's best match, without repeats", () => {
  const data = { results: [{ name: "R1", dishes: [dish("a"), dish("b")] }, { name: "R2", dishes: [dish("c")] }] };
  const step = { name: "search_restaurants", args: {}, ok: true, data };
  assert.deepEqual(foundDishes([step, step]).map((d) => d.dish_id), ["a", "c", "b"]);
});

test("orders merge by id, newest first", () => {
  const merged = mergeOrders([order("1", "PLACED", "2026-01-01")], [order("2", "PLACED", "2026-01-02"), order("1", "DELIVERED", "2026-01-01")]);
  assert.deepEqual(merged.map((o) => o.order_id + o.status), ["2PLACED", "1DELIVERED"]);
});

test("saved chat becomes turns", () => {
  let id = 0;
  const turns = turnsFrom([{ role: "user", content: "hi" }, { role: "assistant", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: "yes" }], () => ++id);
  assert.deepEqual(turns.map((t) => t.kind === "turn" && [t.user, t.reply]), [["hi", "a\n\nb"], ["yes", ""]]);
});

test("countdown", () => assert.equal(clock(65), "1:05"));

test("every dish has a description, and it names no allergen the restaurant does not declare", () => {
  const known = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];
  for (const { name, allergens } of dishes) {
    const text = about(name);
    assert.ok(text, `${name} has no description`);
    const named = text.split(/[^\p{L}]+/u).filter(Boolean).flatMap(allergensNamed).filter((a) => known.includes(a));
    assert.deepEqual(named.filter((a) => !allergens.includes(a)), [], name);
  }
});
