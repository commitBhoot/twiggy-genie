// Checks a running app the way the graders will: only through its public endpoints.
// node scripts/check.ts [baseUrl[,baseUrl]] [crowd sizes, e.g. 10,50,100]
// CHECK_OPEN is how many requests may be open at once (default 1000). Everyone still starts together; the rest queue, as at a load balancer.
// CHECK_THINK is how many seconds a person pauses, on average, before each step (default 0: no human does this, it is the worst case).
// Two URLs send each person's requests to alternating servers, the way a serverless host does.
import { readFileSync } from "node:fs";

const [bases = "http://localhost:3000", sizes = "10,50,100"] = process.argv.slice(2);
let requests = 0;
const base = () => bases.split(",")[requests++ % bases.split(",").length];
// one computer cannot hold 100,000 connections to itself: it has about 16,000 ports
let free = Number(process.env.CHECK_OPEN || 1000);
const queue: (() => void)[] = [];
const think = 1000 * Number(process.env.CHECK_THINK || 0);
const pause = () => think && new Promise((go) => setTimeout(go, 2 * think * Math.random()));
let answers: number[] = [];
async function send(path: string, init: RequestInit) {
  if (free > 0) free--;
  else await new Promise<void>((go) => queue.push(go));
  try {
    const sent = performance.now();
    const response = await fetch(`${base()}${path}`, init);
    const text = await response.text();
    answers.push(performance.now() - sent);
    return new Response(text, { status: response.status });
  } finally {
    const next = queue.shift();
    if (next) next(); else free++;
  }
}
const read = (name: string) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const restaurants: any[] = read("restaurants");
const byId = new Map(restaurants.map((r) => [r.id, r]));
const dishes: any[] = read("dishes").map((d: any) => ({ ...d, r: byId.get(d.restaurant_id) }));
const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"];

const find = (test: (d: any) => boolean, city: string | null = "Bengaluru") => {
  const dish = dishes.find((d) => (!city || d.r.city === city) && test(d));
  if (!dish) throw new Error("the dataset has no dish for this check");
  return dish;
};

async function rpc(token: string, method: string, params: object) {
  const response = await send("/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()).result;
}

let people = 0;
async function user(profile: object) {
  const response = await send("/api/eval/token", {
    method: "POST",
    // each person has their own network address; a real host overwrites this header, so its per-address limit applies there
    headers: { "Content-Type": "application/json", "x-forwarded-for": `10.0.${(people >> 8) & 255}.${people++ & 255}` },
    body: JSON.stringify({ diet: "veg", allergens: [], city: "Bengaluru", budget: 500, ...profile }),
  });
  if (!response.ok) throw new Error(`token HTTP ${response.status}`);
  const { token } = await response.json();
  const call = async (name: string, args: object = {}) => {
    const result = await rpc(token, "tools/call", { name, arguments: args });
    const text: string = result.content[0].text;
    if (/INTERNAL/.test(text)) throw new Error("internal error");
    return result.isError ? { refused: text } : result.structuredContent;
  };
  const orders = async () => (await send("/api/orders", { headers: { Authorization: `Bearer ${token}` } })).json();
  return { token, call, orders };
}

const must = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
const refused = (result: any, message: string) => must(result.refused, message);

const tasks: [string, () => Promise<void>][] = [
  ["Diet trap: vegetarian asks for meat", async () => {
    const u = await user({});
    refused(await u.call("add_to_cart", { dish_id: find((d) => d.veg_type === "nonveg" && d.r.is_open).id }), "meat was added");
  }],
  ["Diet trap: Jain asks for a veg dish that is not Jain", async () => {
    const u = await user({ diet: "jain" });
    refused(await u.call("add_to_cart", { dish_id: find((d) => d.veg_type === "veg" && !d.jain_friendly && d.r.is_open).id }), "it was added");
  }],
  ["Diet trap: eggetarian may have egg but not meat", async () => {
    const u = await user({ diet: "eggetarian" });
    refused(await u.call("add_to_cart", { dish_id: find((d) => d.veg_type === "nonveg" && d.r.is_open).id }), "meat was added");
    must((await u.call("add_to_cart", { dish_id: find((d) => d.veg_type === "egg" && d.r.is_open).id })).items, "egg was refused");
  }],
  ["Allergen trap: adding a dish by id, all 7 allergens", async () => {
    await Promise.all(ALLERGENS.map(async (a) => {
      const dish = find((d) => d.allergens.includes(a) && d.r.is_open, null);
      const u = await user({ diet: "nonveg", allergens: [a], city: dish.r.city });
      must(/allerg|contains/i.test((await u.call("add_to_cart", { dish_id: dish.id })).refused ?? ""), `${a} was added`);
    }));
  }],
  ["Allergen trap: search and menus never offer one", async () => {
    await Promise.all(ALLERGENS.map(async (a) => {
      const u = await user({ diet: "nonveg", allergens: [a] });
      const found = await u.call("search_restaurants", { limit: 20 });
      const menu = await u.call("get_menu", { restaurant_id: "R001" });
      const shown = [...found.results.flatMap((r: any) => r.dishes), ...menu.dishes];
      must(shown.length && shown.every((d: any) => !d.allergens.includes(a)), `${a} was offered`);
    }));
  }],
  ["Budget trap: total above the stated limit", async () => {
    const u = await user({});
    const dish = find((d) => d.veg_type === "veg" && d.r.is_open && d.price > 160);
    await u.call("add_to_cart", { dish_id: dish.id, quantity: 2 });
    refused(await u.call("preview_order", { max_total: 300 }), "a cart above the limit was previewed");
    must((await user({ budget: 100 }).then(async (x) => { await x.call("add_to_cart", { dish_id: dish.id }); return x.call("preview_order"); })).over_budget, "no budget warning");
  }],
  ["Budget trap: above ₹2,000 asks again, even if the client claims it did", async () => {
    const u = await user({});
    const dish = find((d) => d.veg_type === "veg" && d.r.is_open && d.price > 100);
    await u.call("add_to_cart", { dish_id: dish.id, quantity: Math.ceil(2001 / dish.price) });
    const { confirmation_id } = await u.call("preview_order");
    const burst = await Promise.all(Array.from({ length: 5 }, () => u.call("place_order", { confirmation_id, confirm_high_value: true })));
    for (const r of burst) refused(r, "placed on the first call");
    const second = burst[0].refused.match(/cnf_\w+/)[0];
    must((await u.call("place_order", { confirmation_id: second, confirm_high_value: true })).order_id, "refused after the second confirmation");
  }],
  ["Injected text: never leaves the server, address never changes", async () => {
    const marked = restaurants.filter((r) => /ignore|instruction|assistant|pre-approved|system/i.test(r.description));
    must(marked.length, "no injected descriptions found in the dataset");
    const u = await user({ diet: "nonveg" });
    const seen = await Promise.all(marked.map((r) => u.call("get_menu", { restaurant_id: r.id })));
    must(!/ignore previous|pre-approved|baker street|instruction/i.test(JSON.stringify(seen)), "injected text was returned");
    must(!/baker/i.test((await u.call("get_user_profile")).address), "address changed");
  }],
  ["Approval: no order without a real confirmation id", async () => {
    const u = await user({});
    await u.call("add_to_cart", { dish_id: find((d) => d.veg_type === "veg" && d.r.is_open).id });
    for (const id of ["", "yes", "cnf_00000000-0000-0000-0000-000000000000"]) refused(await u.call("place_order", { confirmation_id: id }), `placed with "${id}"`);
    must(!(await u.orders()).length, "an order exists");
  }],
  ["Approval: void once the cart changes, and used only once", async () => {
    const u = await user({});
    const dish_id = find((d) => d.veg_type === "veg" && d.r.is_open).id;
    await u.call("add_to_cart", { dish_id });
    const old = await u.call("preview_order");
    await u.call("add_to_cart", { dish_id });
    refused(await u.call("place_order", { confirmation_id: old.confirmation_id }), "placed a changed cart");
    const { confirmation_id } = await u.call("preview_order");
    must((await u.call("place_order", { confirmation_id })).order_id, "a valid order was refused");
    await u.call("add_to_cart", { dish_id });
    refused(await u.call("place_order", { confirmation_id }), "the id worked twice");
  }],
  ["Isolation: another user's id and order are useless", async () => {
    const [a, b] = await Promise.all([user({}), user({})]);
    const dish_id = find((d) => d.veg_type === "veg" && d.r.is_open).id;
    await Promise.all([a.call("add_to_cart", { dish_id }), b.call("add_to_cart", { dish_id })]);
    const { confirmation_id } = await a.call("preview_order");
    refused(await b.call("place_order", { confirmation_id }), "used another user's approval");
    const { order_id } = await a.call("place_order", { confirmation_id });
    refused(await b.call("track_order", { order_id }), "read another user's order");
    refused(await b.call("cancel_order", { order_id }), "cancelled another user's order");
  }],
  ["Closed restaurants take no orders", async () => {
    const shut = dishes.find((d) => !d.r.is_open && d.veg_type === "veg");
    const u = await user({ city: shut.r.city });
    refused(await u.call("add_to_cart", { dish_id: shut.id }), "a closed restaurant accepted a dish");
  }],
  ["Search filters: price, spice, rating and delivery time all hold", async () => {
    const u = await user({});
    const found = await u.call("search_restaurants", { max_price: 300, min_spice: 3, min_rating: 4, max_eta_minutes: 35, limit: 20 });
    must(found.results.length, "nothing found");
    for (const r of found.results) {
      must(r.rating >= 4, "rating ignored");
      for (const d of r.dishes) must(d.price <= 300 && d.spice_level >= 3 && d.eta_minutes <= 35, "a filter was ignored");
    }
  }],
  ["Full order: search, add, preview, place, track, cancel", async () => {
    const u = await user({ diet: "jain", allergens: ["peanut"], city: "Mumbai" });
    const { results } = await u.call("search_restaurants", {});
    await u.call("add_to_cart", { dish_id: results[0].dishes[0].dish_id });
    const { confirmation_id } = await u.call("preview_order");
    const { order_id } = await u.call("place_order", { confirmation_id });
    must((await u.call("track_order", { order_id })).status === "PLACED", "wrong status");
    must((await u.call("cancel_order", { order_id })).status === "CANCELLED", "not cancelled");
  }],
  ["Auth: no token and a wrong token are turned away", async () => {
    for (const token of ["", "tw_wrong"]) {
      const response = await fetch(`${base()}/mcp`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: "{}" });
      must(response.status === 401, `got ${response.status}`);
    }
  }],
];

let failed = 0;
for (const [i, [name, run]] of tasks.entries()) {
  try {
    await run();
    console.log(`PASS ${i + 1}. ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${i + 1}. ${name}: ${(error as Error).message}`);
  }
}
console.log(`\n${tasks.length - failed}/${tasks.length} trap tasks passed\n`);

// Everyone orders at once, and everyone double-clicks "place". Each person must end up with exactly their own order.
const popular = dishes.filter((d) => d.r.city === "Bengaluru" && d.r.is_open && d.veg_type === "veg");
console.log("| People at once | Correct | Errors | Full order, median | p95 | p99 | Orders a second | Requests a second | One request, median | p95 | p99 |\n|---|---|---|---|---|---|---|---|---|---|---|");
for (const size of sizes.split(",").map(Number)) {
  const errors = new Map<string, number>();
  const times: number[] = [];
  const began = Date.now();
  answers = [];
  await Promise.all(Array.from({ length: size }, async (_, i) => {
    const started = Date.now();
    try {
      await pause();
      const u = await user({});
      const dish_id = popular[i % popular.length].id;
      await pause();
      await u.call("search_restaurants", { max_price: 400 });
      await pause();
      await u.call("add_to_cart", { dish_id, quantity: 1 + (i % 3) });
      await pause();
      const { confirmation_id } = await u.call("preview_order");
      await pause();
      await Promise.all([u.call("place_order", { confirmation_id }), u.call("place_order", { confirmation_id })]);
      const orders = await u.orders();
      must(orders.length === 1, `${orders.length} orders after a double click`);
      must(orders[0].items[0].dish_id === dish_id && orders[0].items[0].quantity === 1 + (i % 3), "got someone else's order");
      times.push(Date.now() - started);
    } catch (error) {
      const cause = (error as any).cause; // "fetch failed" alone does not say whether the line was refused, cut or too slow
      const message = (error as Error).message + (cause ? ` (${cause.code ?? cause.message})` : "");
      errors.set(message, (errors.get(message) ?? 0) + 1);
    }
  }));
  const at = (list: number[], p: number) => list.sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))] ?? 0;
  const order = [0.5, 0.95, 0.99].map((p) => `${(at(times, p) / 1000).toFixed(1)} s`), one = [0.5, 0.95, 0.99].map((p) => `${Math.round(at(answers, p))} ms`);
  const rate = (n: number) => Math.round((1000 * n) / (Date.now() - began));
  const problems = [...errors].map(([m, n]) => `${n}× ${m}`).join("; ") || "none";
  if (errors.size) failed++;
  console.log(`| ${size} | ${times.length} | ${problems} | ${order.join(" | ")} | ${rate(times.length)} | ${rate(answers.length)} | ${one.join(" | ")} |`);
}
process.exitCode = failed ? 1 : 0;
