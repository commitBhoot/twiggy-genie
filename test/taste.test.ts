import { test } from "node:test";
import assert from "node:assert/strict";

process.env.PGLITE_DIR = "memory://";
process.env.DATABASE_URL = "";
process.env.WEATHER = "off";
process.env.CATALOGUE_SECONDS = "0"; // these tests change dishes and look again at once
for (const name of ["DELIVERY_FEE", "PACKAGING_FEE", "TAX_PERCENT", "SIM_STAGE_SECONDS"]) delete process.env[name];

const { createUser, createToken, userByToken, updateProfile } = await import("../lib/auth.ts");
const shop = await import("../lib/commerce.ts");
const group = await import("../lib/group.ts");
const taste = await import("../lib/taste.ts");
const { busyChance, demandModel, fairPrice, priceModel } = await import("../lib/demand.ts");
const { baseName } = await import("../lib/rank.ts");
const { q } = await import("../lib/db.ts");

let n = 0;
async function person(profile: object = {}, email = `t${++n}@test.dev`) {
  const input = { diet: "veg", city: "Pune", name: `Person ${n}`, ...profile };
  const id = await createUser(email, "test-password-1", input);
  const token = await createToken(id);
  return { id, me: () => userByToken(token), change: (p: object) => updateProfile(id, { ...input, ...p }) };
}
type Person = Awaited<ReturnType<typeof person>>;
const code = (expected: string) => (error: any) => error.code === expected || assert.fail(`${error.code}: ${error.message}`);

async function dishLike(where: string, city = "Pune") {
  const [d] = await q(`select d.*, r.cuisine from dishes d join restaurants r on r.id = d.restaurant_id where r.city=$1 and r.is_open and ${where} order by d.id limit 1`, [city]);
  assert.ok(d, `the dataset has a dish where ${where}`);
  return d;
}
/** An order in the past, written straight to the table. */
const ordered = (p: Person, d: any, daysAgo = 1, hourIst = 20) => q(
  `insert into orders(id, user_id, restaurant_id, items, total, address, eta_minutes, placed_at) values($1,$2,$3,$4,$5,'x',20,$6)`,
  [`o${++n}`, p.id, d.restaurant_id, JSON.stringify([{ dish_id: d.id, name: d.name, quantity: 1, price: d.price }]), d.price,
    new Date(Date.UTC(2026, 11, 20 - daysAgo, hourIst - 5, 0) - 30 * 60_000)]);
const NOW = new Date(Date.UTC(2026, 11, 20, 14, 30)); // 8 pm in India

test("picks change with the time of day", async () => {
  const p = await person();
  const at = async (utcHour: number) => (await taste.recommend(await p.me(), {}, [], new Date(Date.UTC(2026, 11, 20, utcHour)))).picks[0];
  assert.equal(taste.slotAt(new Date(Date.UTC(2026, 11, 20, 3))).name, "Breakfast");
  assert.equal(taste.slotAt(new Date(Date.UTC(2026, 11, 20, 20))).name, "Late night");
  assert.notEqual((await at(3)).cuisine, (await at(12)).cuisine);
});

test("someone with no orders still gets picks, and is told what they rest on", async () => {
  const r = await taste.recommend(await (await person()).me(), {}, [], NOW);
  assert.equal(r.evidence, "none");
  assert.equal(r.picks.length, 3);
  assert.ok(r.picks.every((d) => d.reasons.length && !d.reasons.some((x) => /you often|ordered this before/i.test(x))));
  assert.equal(new Set(r.picks.map((d) => baseName(d.name))).size, 3);
});

test("past orders move the picks, and forgetting them undoes it", async () => {
  const [a, b] = [await person(), await person()];
  const chinese = await dishLike("r.cuisine='Chinese' and d.veg_type='veg'"), dosa = await dishLike("r.cuisine='South Indian' and d.veg_type='veg'");
  for (let i = 1; i <= 4; i++) { await ordered(a, chinese, i); await ordered(b, dosa, i); }
  const top = async (p: Person) => (await taste.recommend(await p.me(), {}, [], NOW)).picks[0];
  assert.equal((await top(a)).cuisine, "Chinese");
  assert.equal((await top(b)).cuisine, "South Indian");
  const profile = await taste.tasteProfile(await a.me(), NOW);
  assert.equal(profile.usual_now, baseName(chinese.name));
  assert.deepEqual(profile.cuisines, [{ name: "Chinese", share: 100 }]);
  await taste.forgetTaste(await a.me());
  assert.equal((await taste.tasteProfile(await a.me(), NOW)).orders, 0);
});

test("taste never outranks diet, allergies or the budget", async () => {
  const p = await person({ diet: "nonveg", budget: 200 });
  const chicken = await dishLike("d.veg_type='nonveg'", "Pune"), sweet = await dishLike("d.name like 'Peanut Chikki%'");
  for (let i = 1; i <= 5; i++) { await ordered(p, chicken, i); await ordered(p, sweet, i); }
  await p.change({ diet: "jain", allergens: ["peanut", "dairy"], budget: 200 });
  const me = await p.me();
  const every = [await taste.recommend(me, {}, ["gluten"], NOW), ...await Promise.all(taste.CRAVINGS.map((craving) => taste.recommend(me, { craving }, ["gluten"], NOW)))]
    .flatMap((r) => [...r.picks, ...r.specials]);
  assert.ok(every.length);
  for (const d of every) assert.ok(d.jain_friendly && d.veg_type === "veg" && !d.allergens.some((a) => ["peanut", "dairy", "gluten"].includes(a)), d.name);
  const daily = await taste.recommend(me, { max_price: 200 }, [], NOW);
  assert.ok(daily.picks.every((d) => d.price <= 200));
});

test("a city trend needs five different real people", async () => {
  const dish = await dishLike("d.veg_type='veg'", "Mumbai");
  const now = new Date();
  const buy = (p: Person) => q("insert into orders(id, user_id, restaurant_id, items, total, address, eta_minutes) values($1,$2,$3,$4,100,'x',20)",
    [`o${++n}`, p.id, dish.restaurant_id, JSON.stringify([{ dish_id: dish.id, name: dish.name, quantity: 1, price: 100 }])]);
  const people = [];
  for (let i = 0; i < 4; i++) people.push(await person({ city: "Mumbai" }));
  for (const p of people) { await buy(p); await buy(p); }
  for (let i = 0; i < 3; i++) await buy(await person({ city: "Mumbai" }, `eval-${i}@eval.invalid`));
  const quiet = await taste.cityTrends("Mumbai", now);
  assert.deepEqual(quiet.dishes, []);
  assert.match(quiet.note, /Not enough real orders/);
  await buy(await person({ city: "Mumbai" }));
  assert.deepEqual((await taste.cityTrends("Mumbai", now)).dishes, [{ name: baseName(dish.name), people: 5 }]);
  const known = taste.popularNow("Mumbai", now);
  assert.equal(taste.popularNow("Mumbai", now), known, "worked out once, not on every opening of the app");
  assert.equal((await known).dishes.length, 1);
});

test("repeating an order re-checks price, opening and allergies", async () => {
  const p = await person();
  const [keep, drop] = await q(`select d.* from dishes d join restaurants r on r.id = d.restaurant_id where r.city='Pune' and r.is_open and d.veg_type='veg'
    and r.id = (select r2.id from restaurants r2 join dishes d2 on d2.restaurant_id = r2.id where r2.city='Pune' and r2.is_open and d2.veg_type='veg' and d2.allergens ? 'dairy'
      and exists (select 1 from dishes d3 where d3.restaurant_id = r2.id and d3.veg_type='veg' and not d3.allergens ? 'dairy') limit 1)
    order by d.allergens ? 'dairy', d.id`).then((rows) => [rows[0], rows.at(-1)]);
  for (const d of [keep, drop]) await shop.addToCart(await p.me(), { dish_id: d.id });
  const { confirmation_id } = await shop.previewOrder(await p.me());
  const { order_id } = await shop.placeOrder(await p.me(), confirmation_id);
  await q("update dishes set price = price + 7 where id=$1", [keep.id]);
  await p.change({ allergens: ["dairy"] });
  const again = await shop.repeatOrder(await p.me(), order_id);
  assert.deepEqual(again.items.map((i) => [i.dish_id, i.price]), [[keep.id, keep.price + 7]]);
  assert.equal(again.changes.length, 2);
  assert.ok(again.changes.find((c) => c.name === drop.name)!.instead.every((d) => !d.allergens.includes("dairy")));
  await assert.rejects(shop.repeatOrder(await p.me(), order_id), code("OTHER_RESTAURANT"));
  const stranger = await person();
  await assert.rejects(shop.repeatOrder(await stranger.me(), order_id), code("NOT_FOUND"));
});

/** A host with one veg dish on the cart, and a restaurant that also sells meat and something with an allergen. */
async function party() {
  const [r] = await q(`select r.id from restaurants r where r.city='Mumbai' and r.is_open
    and exists (select 1 from dishes where restaurant_id=r.id and veg_type='nonveg') and exists (select 1 from dishes where restaurant_id=r.id and veg_type='veg' and jsonb_array_length(allergens)>0)
    and exists (select 1 from dishes where restaurant_id=r.id and veg_type='veg' and jsonb_array_length(allergens)=0) limit 1`);
  const all = await q("select * from dishes where restaurant_id=$1 order by id", [r.id]);
  const plain = all.find((d) => d.veg_type === "veg" && !d.allergens.length), meat = all.find((d) => d.veg_type === "nonveg"), risky = all.find((d) => d.veg_type === "veg" && d.allergens.length);
  const host = await person({ city: "Mumbai", name: "Asha" });
  await shop.addToCart(await host.me(), { dish_id: plain.id });
  const { group_id } = await group.openGroup(await host.me());
  return { host, group_id, plain, meat, risky };
}

test("a group order checks each dish against the person eating it", async () => {
  const { host, group_id, plain, meat, risky } = await party();
  const kabir = await person({ diet: "nonveg", name: "Kabir" }), meera = await person({ name: "Meera", allergens: risky.allergens });
  for (const f of [kabir, meera]) await group.joinGroup(await f.me(), group_id);
  await assert.rejects(group.addToGroup(await meera.me(), group_id, { dish_id: risky.id, quantity: 1 }), code("UNSAFE_DISH"));
  await assert.rejects(group.addToGroup(await meera.me(), group_id, { dish_id: meat.id, quantity: 1 }), code("UNSAFE_DISH"));
  await assert.rejects(shop.addToCart(await host.me(), { dish_id: meat.id }), code("UNSAFE_DISH"), "the host's own rules still hold");
  await group.addToGroup(await kabir.me(), group_id, { dish_id: meat.id, quantity: 2 });
  await group.addToGroup(await meera.me(), group_id, { dish_id: plain.id, quantity: 1 });
  const cart = await shop.viewCart(await host.me());
  assert.deepEqual(cart.items.map((i) => [i.dish_id, i.quantity, i.for]), [[plain.id, 1, undefined], [meat.id, 2, "Kabir"], [plain.id, 1, "Meera"]]);
  const preview = await shop.previewOrder(await host.me());
  assert.ok(preview.checks.includes("Each friend's dishes match their own diet and allergies"));

  // a friend becomes allergic after adding: their dish now blocks the order, whoever pays
  await kabir.change({ diet: "veg" });
  await assert.rejects(shop.placeOrder(await host.me(), preview.confirmation_id), (e: any) => e.code === "UNSAFE_DISH" && /no longer fits Kabir's own rules/.test(e.message) && !/veg/i.test(e.message), "the host is not told which rule");
  await kabir.change({ diet: "nonveg" });

  // a friend's late change voids what the host approved
  await group.addToGroup(await kabir.me(), group_id, { dish_id: meat.id, quantity: 1 });
  await assert.rejects(shop.placeOrder(await host.me(), preview.confirmation_id), code("BAD_CONFIRMATION"));
  const fresh = await shop.previewOrder(await host.me());
  const approved = await shop.approveOrder(await host.me(), fresh.confirmation_id, 1);
  const order = "order" in approved ? approved.order! : await shop.placeOrder(await host.me(), fresh.confirmation_id, true);
  assert.equal(order.items.length, 3);

  const seen = await group.groupView(await kabir.me(), group_id);
  assert.equal(seen.order_status, "PLACED");
  assert.equal(seen.people.reduce((sum, p) => sum + p.pays, 0), order.total);
  assert.equal(seen.people.find((p) => p.you)!.pays, meat.price);
  await assert.rejects(group.addToGroup(await kabir.me(), group_id, { dish_id: meat.id, quantity: 1 }), code("GROUP_CLOSED"));
  assert.deepEqual((await taste.tasteProfile(await host.me())).favourites, [baseName(plain.name)], "friends' dishes do not become the host's taste");
});

test("a group shows friends only what they need, and shuts out everyone else", async () => {
  const { host, group_id, plain } = await party();
  await host.change({ allergens: ["shellfish"], budget: 777, address: "7 Secret Lane" });
  const friend = await person({ name: "Zoya", budget: 10 }), stranger = await person();
  await assert.rejects(group.groupView(await stranger.me(), group_id), code("NOT_A_MEMBER"));
  await assert.rejects(group.addToGroup(await stranger.me(), group_id, { dish_id: plain.id, quantity: 1 }), code("NOT_A_MEMBER"));
  await assert.rejects(group.joinGroup(await stranger.me(), "guess"), code("NO_GROUP"));
  await group.joinGroup(await friend.me(), group_id);
  const seen = await group.addToGroup(await friend.me(), group_id, { dish_id: plain.id, quantity: 1 });
  assert.ok(seen.over_your_budget);
  assert.doesNotMatch(JSON.stringify({ ...seen, menu: [] }), /shellfish|777|Secret Lane|@test/);
  const other = await q("select d.id from dishes d join restaurants r on r.id = d.restaurant_id where r.city='Mumbai' and r.is_open and d.veg_type='veg' and r.id<>$1 limit 1", [plain.restaurant_id]);
  await assert.rejects(group.addToGroup(await friend.me(), group_id, { dish_id: other[0].id, quantity: 1 }), code("OTHER_RESTAURANT"));
  const left = await group.closeGroup(await host.me());
  assert.equal(left.items.length, 1, "ending the group removes friends' dishes only");
  await assert.rejects(group.groupView(await friend.me(), group_id), code("NO_GROUP"));
});

test("fees are split so the shares add up to the rupee", async () => {
  process.env.DELIVERY_FEE = "41";
  try {
    const { host, group_id, plain } = await party();
    for (const name of ["B", "C"]) {
      const f = await person({ name });
      await group.joinGroup(await f.me(), group_id);
      await group.addToGroup(await f.me(), group_id, { dish_id: plain.id, quantity: 1 });
    }
    const view = await group.groupView(await host.me(), group_id);
    assert.deepEqual(view.people.map((p) => p.pays - plain.price), [15, 13, 13]);
    assert.equal(view.people.reduce((s, p) => s + p.pays, 0), view.total);
  } finally {
    delete process.env.DELIVERY_FEE;
  }
});

test("a warning keeps one person's food away from another's allergy", async () => {
  const { host, group_id, risky } = await party();
  const eats = await person({ name: "Eats" }), avoids = await person({ name: "Avoids", allergens: risky.allergens });
  for (const f of [eats, avoids]) await group.joinGroup(await f.me(), group_id);
  await group.addToGroup(await eats.me(), group_id, { dish_id: risky.id, quantity: 1 });
  const plain = (await shop.viewCart(await host.me())).items[0].dish_id;
  await group.addToGroup(await avoids.me(), group_id, { dish_id: plain, quantity: 1 });
  const { warnings } = await shop.previewOrder(await host.me());
  assert.ok(warnings.some((w) => w.includes(risky.name) && w.includes("Keep it apart")), warnings.join());
  assert.ok(!warnings.join().includes("Avoids"));
});

test("the demand model scores the same here as in Python", () => {
  const { checks } = demandModel();
  assert.equal(checks.length, 48);
  for (const c of checks) assert.ok(Math.abs(busyChance(c.city, c.cuisine, c.price_rank) - c.busy) < 0.0005, `${c.city} ${c.cuisine}`);
});

test("demand nudges but cannot outweigh what someone actually orders", async () => {
  const p = await person({ city: "Chennai" });
  const cuisine = ["Seafood", "Healthy", "Chinese"], [dish] = await q(
    "select d.*, r.cuisine from dishes d join restaurants r on r.id=d.restaurant_id where r.city='Chennai' and r.is_open and r.cuisine = any($1) and d.veg_type='veg' order by d.id limit 1", [cuisine]);
  for (let i = 1; i <= 4; i++) await ordered(p, dish, i);
  assert.equal((await taste.recommend(await p.me(), {}, [], NOW)).picks[0].cuisine, dish.cuisine);
});

test("the fair price matches Python, and the value pick is not dearer than its fair price", async () => {
  for (const c of priceModel().checks) assert.ok(Math.abs(fairPrice(c.dish, c.city, c.price_band)! / c.fair - 1) < 0.001, `${c.dish} ${c.city}`);
  assert.equal(fairPrice("Sushi", "Pune", 1), null);
  for (const city of ["Pune", "Mumbai", "Delhi"]) {
    const p = await person({ city, budget: 500 });
    const pick = (await taste.recommend(await p.me(), {}, [], NOW)).picks.find((x) => x.kind === "Smart value pick")!;
    const [{ price_band }] = await q("select price_band from restaurants where id=$1", [pick.restaurant_id]);
    assert.ok(pick.price <= fairPrice(baseName(pick.name), city, price_band)!, `${pick.name} ₹${pick.price}`);
    assert.ok(!("fair" in pick));
  }
});

test("filters on a craving look at every open dish, not only the ones first shown", async () => {
  const p = await person({ allergens: ["peanut"] });
  const user = await p.me();
  const feed = async (filters?: object) => (await taste.crave(user, { filters }, [], NOW)).dishes;
  const cheap = (await shop.search(user, { max_price: 200, limit: 1000, dishes_each: 1000 })).results.flatMap((r) => r.dishes);
  const names = new Set(cheap.map((d) => baseName(d.name)));
  const shown = await feed({ max_price: 200 });
  assert.ok(shown.length > (await feed()).filter((d) => d.price <= 200).length);
  assert.equal(shown.length, Math.min(names.size, 21));
  assert.ok(shown.every((d) => d.price <= 200 && !d.allergens.includes("peanut")));
  assert.ok((await feed({ min_rating: 4.5 })).every((d) => d.rating >= 4.5), "the rating is the dish's own");
  assert.deepEqual(await feed({ query: "zzzz" }), []);
});

test("the Crave feed shows safe dishes once each, and learns from Save and Skip", async () => {
  const p = await person({ allergens: ["peanut"] });
  const feed = async (o: object = {}) => (await taste.crave(await p.me(), o, [], NOW)).dishes;
  const before = await feed();
  assert.ok(before.length > 5 && before.every((d) => d.veg_type === "veg" && !d.allergens.includes("peanut")));
  assert.equal(new Set(before.map((d) => baseName(d.name))).size, before.length);

  await taste.vote(await p.me(), before[0].dish_id, false);
  await taste.vote(await p.me(), before[4].dish_id, true);
  const after = await feed();
  assert.ok(!after.some((d) => d.dish_id === before[0].dish_id), "a skipped dish stays away");
  assert.ok(after.findIndex((d) => baseName(d.name) === baseName(before[4].name)) < 4, "a saved dish moves up");
  assert.deepEqual((await feed({ saved: true })).map((d) => d.dish_id), [before[4].dish_id]);

  // a saved dish is still dropped when the person's rules stop allowing it
  const nut = await dishLike("d.allergens @> '[\"peanut\"]' and d.veg_type='veg'");
  await taste.vote(await p.me(), nut.id, true);
  assert.ok(!(await feed({ saved: true })).some((d) => d.dish_id === nut.id));

  await assert.rejects(taste.vote(await p.me(), "nope", true), code("UNKNOWN_DISH"));
  await taste.forgetTaste(await p.me());
  assert.deepEqual(await feed({ saved: true }), []);
});
