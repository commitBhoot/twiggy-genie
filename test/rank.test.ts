import assert from "node:assert/strict";
import test from "node:test";
import { baseName, oneSlip, rank } from "../lib/rank.ts";

const dish = (name: string, extra = {}) => ({ name, price: 200, rating: 4, eta: 30, restaurant: "Tadka Point 1", cuisine: "South Indian", restaurantRating: 4, ...extra });
const menu = [dish("Mysore Masala Dosa (Large)", { rating: 4.9 }), dish("Masala Dosa"), dish("Egg Biryani"), dish("Hyderabadi Chicken Biryani"), dish("Pani Puri")];
const top = (query: string) => baseName(rank(menu, query)[0].item.name);

test("finds the dish meant, through typos, Hindi and extra words", () => {
  assert.equal(top("masala dosa"), "Masala Dosa");
  assert.equal(top("mysore dosa"), "Mysore Masala Dosa");
  assert.equal(top("murgh briyani"), "Hyderabadi Chicken Biryani");
  assert.equal(top("mujhe golgappa chahiye"), "Pani Puri");
  assert.equal(top("I want some egg biryni please"), "Egg Biryani");
});

test("a partial match is never reported as exact", () => {
  assert.equal(rank(menu, "paneer biryani").some((x) => x.exact), false);
  assert.ok(rank(menu, "jain gluten free").every((x) => x.exact), "diet words are filters, not dish names");
});

test("one slip means one", () => {
  for (const [a, b] of [["dosa", "dsa"], ["dosa", "doosa"], ["dosa", "dose"], ["dosa", "dsoa"], ["dosa", "dosa"]]) assert.ok(oneSlip(a, b), `${a} ${b}`);
  assert.equal(oneSlip("dosa", "vada"), false);
});
