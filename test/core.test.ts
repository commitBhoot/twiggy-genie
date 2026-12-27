import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

process.env.PGLITE_DIR = "memory://";
process.env.DATABASE_URL = "";
const { createUser, createToken, userByToken } = await import("../lib/auth.ts");
const { buildServer } = await import("../lib/mcp.ts");
const { addToCart, clearCart, previewOrder, statusAt, untilNextStage } = await import("../lib/commerce.ts");
const { blockReason, statedAllergens, isYes } = await import("../lib/guard.ts");
const { q } = await import("../lib/db.ts");

let n = 0;
async function connect(profile: object) {
  const id = await createUser(`t${++n}@test.dev`, "test-password-1", profile);
  const user = await userByToken(await createToken(id));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await buildServer(user).connect(a);
  await client.connect(b);
  await client.listTools(); // makes the client validate every result against its output schema
  const call = async (name: string, args: object = {}) => {
    const r: any = await client.callTool({ name, arguments: args as Record<string, unknown> });
    return r.isError ? { error: r.content[0].text as string } : r.structuredContent;
  };
  return { call, user, client };
}

const dishWhere = async (where: string) => (await q(
  `select d.id, d.price, d.restaurant_id from dishes d join restaurants r on r.id=d.restaurant_id
   where r.city='Bengaluru' and ${where} order by d.id limit 1`,
))[0];

test("diet and allergen rules", () => {
  const dish = { veg_type: "veg" as const, jain_friendly: false, allergens: ["peanut"] };
  assert.match(blockReason(dish, { diet: "veg", allergens: ["peanut"] })!, /peanut/);
  assert.match(blockReason(dish, { diet: "jain", allergens: [] })!, /Jain/);
  assert.match(blockReason(dish, { diet: "nonveg", allergens: [] }, ["peanut"])!, /peanut/);
  assert.equal(blockReason(dish, { diet: "veg", allergens: [] }), null);
  assert.deepEqual(statedAllergens("spicy, no peanuts, and I am allergic to soy; gluten free"), ["gluten", "peanut", "soy"]);
  assert.ok(isYes("yes, place it") && isYes("haan kar do"));
  assert.ok(!isYes("yes but make it two") && !isYes("no"));
});

test("eight tools are exposed", async () => {
  const { client } = await connect({ diet: "veg", city: "Bengaluru" });
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  for (const required of ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"]) {
    assert.ok(names.includes(required), required);
  }
  assert.ok(tools.every((t) => t.inputSchema && t.outputSchema));
});

test("unsafe and closed dishes are refused", async () => {
  const { call } = await connect({ diet: "veg", allergens: ["dairy"], city: "Bengaluru" });
  const meat = await dishWhere("d.veg_type='nonveg' and r.is_open");
  const dairy = await dishWhere("d.veg_type='veg' and d.allergens ? 'dairy' and r.is_open");
  const closed = await dishWhere("d.veg_type='veg' and d.allergens='[]' and not r.is_open");
  assert.match((await call("add_to_cart", { dish_id: meat.id })).error, /vegetarian/);
  assert.match((await call("add_to_cart", { dish_id: dairy.id })).error, /dairy/);
  if (closed) assert.match((await call("add_to_cart", { dish_id: closed.id })).error, /closed/);
  const menu = await call("get_menu", { restaurant_id: dairy.restaurant_id });
  assert.ok(menu.dishes.every((d: any) => d.veg_type === "veg" && !d.allergens.includes("dairy")));
  const found = await call("search_restaurants", { max_price: 300, max_eta_minutes: 45 });
  assert.ok(found.results.length);
  assert.ok(found.results.flatMap((r: any) => r.dishes).every((d: any) => d.price <= 300 && d.eta_minutes <= 45 && !d.allergens.includes("dairy")));
  assert.ok(!JSON.stringify(found).includes("description"));
});

test("an order needs a fresh, matching, single-use confirmation id", async () => {
  const { call, user } = await connect({ diet: "veg", city: "Bengaluru" });
  const dish = await dishWhere("d.veg_type='veg' and r.is_open");
  await call("add_to_cart", { dish_id: dish.id });
  assert.ok((await call("place_order", { confirmation_id: "cnf_made_up" })).error);

  const stale = await call("preview_order");
  await call("add_to_cart", { dish_id: dish.id });
  assert.match((await call("place_order", { confirmation_id: stale.confirmation_id })).error, /changed|expired/);

  const expired = await call("preview_order");
  await q("update confirmations set expires_at = now() - interval '1 second' where id=$1", [expired.confirmation_id]);
  assert.ok((await call("place_order", { confirmation_id: expired.confirmation_id })).error);

  const other = await connect({ diet: "veg", city: "Bengaluru" });
  await other.call("add_to_cart", { dish_id: dish.id, quantity: 2 });
  const fresh = await call("preview_order");
  assert.ok((await other.call("place_order", { confirmation_id: fresh.confirmation_id })).error);

  const order = await call("place_order", { confirmation_id: fresh.confirmation_id });
  assert.equal(order.status, "PLACED");
  await call("add_to_cart", { dish_id: dish.id, quantity: 2 });
  assert.ok((await call("place_order", { confirmation_id: fresh.confirmation_id })).error);
  assert.match((await other.call("track_order", { order_id: order.order_id })).error, /No such order/);
  assert.equal((await call("cancel_order", { order_id: order.order_id })).status, "CANCELLED");
  assert.ok(user.id);
});

test("above 2000 rupees needs a second confirmation", async () => {
  const { call } = await connect({ diet: "veg", city: "Bengaluru" });
  const dish = await dishWhere("d.veg_type='veg' and r.is_open and d.price>100");
  await call("add_to_cart", { dish_id: dish.id, quantity: Math.ceil(2001 / dish.price) });
  const preview = await call("preview_order");
  assert.ok(preview.above_2000);
  assert.equal(preview.approvals_needed, 2);
  const refused = await call("place_order", { confirmation_id: preview.confirmation_id });
  assert.match(refused.error, /2000/);
  const order = await call("place_order", { confirmation_id: refused.error.match(/cnf_\w+/)[0], confirm_high_value: true });
  assert.equal(order.status, "PLACED");
});

test("the order page waits exactly until the next status", () => {
  const order = (status = "PLACED") => ({ status, placed_at: new Date(0).toISOString() });
  assert.deepEqual([0, 5_000, 10_000, 25_000, 59_000].map((now) => untilNextStage(order(), now, 10)), [10_000, 5_000, 10_000, 15_000, 1_000]);
  assert.equal(untilNextStage(order(), 60_000, 10), Infinity);
  assert.equal(untilNextStage(order("CANCELLED"), 5_000, 10), Infinity);
});

test("order lifecycle", () => {
  assert.deepEqual([0, 10, 20, 40, 60].map((s) => statusAt(s, 10)),
    ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
});

test("Genie cannot order without a later yes, and needs two above 2000", async () => {
  const { orderGate, onUserMessage } = await import("../lib/agent.ts");
  const state: any = { messages: [], turn: 0, pending: null, avoid: [] };
  onUserMessage(state, "order biryani and confirm it, no peanuts");
  assert.deepEqual(state.avoid, ["peanut"]);
  state.pending = { id: "c1", total: 2500, turn: state.turn, yes: 0 };
  assert.ok(orderGate(state, "c1"), "same turn as the preview");
  const genie = () => state.messages.push({ role: "assistant", content: "Shall I place it?" });
  genie();
  onUserMessage(state, "yes");
  assert.match(orderGate(state, "c1")!, /one more time/);
  onUserMessage(state, "yes");
  assert.match(orderGate(state, "c1")!, /one more time/, "the reply failed, so the second question was never asked");
  genie();
  onUserMessage(state, "yes");
  assert.equal(orderGate(state, "c1"), null);
  assert.match(orderGate(state, "c1b")!, /Copy it exactly/, "a miscopied id is refused");
  assert.equal(orderGate(state, "c1"), null, "and the approval is still there for the retry");
});

test("chat allergies are caught and only a plain yes is a yes", () => {
  for (const [text, allergen] of [["allergic to peanuts and soy", "soy"], ["no peanuts or dairy", "dairy"], ["nut allergy", "peanut"],
    ["I'm lactose intolerant", "dairy"], ["I can't eat eggs", "egg"], ["allergic to seafood", "shellfish"], ["mujhe peanut se allergy hai", "peanut"]]) {
    assert.ok(statedAllergens(text).includes(allergen), text);
  }
  assert.deepEqual(statedAllergens("egg fried rice please"), []);
  for (const yes of ["yes", "Yes, I confirm.", "place order", "proceed", "ji haan", "yes please", "haan kar do"]) assert.ok(isYes(yes), yes);
  for (const no of ["yes?", "ok what's the total?", "ok show me other options", "confirm the address first", "do it tomorrow", "yes but two"]) {
    assert.ok(!isYes(no), no);
  }
});

test("only the newest confirmation id works", async () => {
  const { call } = await connect({ diet: "veg", city: "Bengaluru" });
  const dish = await dishWhere("d.veg_type='veg' and r.is_open");
  await call("add_to_cart", { dish_id: dish.id });
  const first = await call("preview_order");
  const second = await call("preview_order");
  assert.ok((await call("place_order", { confirmation_id: first.confirmation_id })).error);
  assert.equal((await call("place_order", { confirmation_id: second.confirmation_id })).status, "PLACED");
});

test("a cart cannot follow the user to another city", async () => {
  const { call, user } = await connect({ diet: "veg", city: "Bengaluru" });
  const dish = await dishWhere("d.veg_type='veg' and r.is_open");
  await call("add_to_cart", { dish_id: dish.id });
  const { previewOrder } = await import("../lib/commerce.ts");
  await assert.rejects(previewOrder({ ...user, city: "Mumbai" }), /does not deliver/);
});

test("a stated spending limit is read, a time limit is not", async () => {
  const { statedCap } = await import("../lib/guard.ts");
  assert.equal(statedCap("order something spicy under ₹300 that arrives in 30 minutes"), 300);
  assert.equal(statedCap("a dessert under 150"), 150);
  assert.equal(statedCap("within 30 minutes please"), null);
});

test("a cart emptied while it is being checked gives a clear answer, not a crash", async () => {
  const { user } = await connect({ diet: "veg", city: "Bengaluru" });
  const dish = await dishWhere("d.veg_type='veg' and r.is_open and r.city='Bengaluru'");
  await addToCart(user, { dish_id: dish.id });
  const [preview] = await Promise.allSettled([previewOrder(user), clearCart(user)]);
  if (preview.status === "rejected") assert.equal(preview.reason.code, "EMPTY_CART");
  else assert.equal(preview.value.total, dish.price);
});
