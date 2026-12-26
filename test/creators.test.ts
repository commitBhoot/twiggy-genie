import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, test } from "node:test";

// a stand-in for YouTube
const asked: { path: string; params: URLSearchParams; key: unknown }[] = [];
const WHEN = new Date().toISOString();
const video = (id: string, title: string, views: number, more: any = {}) => ({
  id, snippet: { title, channelTitle: `Channel ${id[0]}`, publishedAt: WHEN }, contentDetails: { duration: more.duration ?? "PT45S" }, statistics: { viewCount: String(views) },
  status: { embeddable: more.embeddable ?? true, madeForKids: more.kids ?? false }, player: { embedHeight: "800", embedWidth: more.wide ? "1422" : "450" },
  ...(more.paid && { paidProductPlacementDetails: { hasPaidProductPlacement: true } }),
});
const VIDEOS = [
  video("aaaaaaaaaaa", "Best masala dosa ever", 500), video("bbbbbbbbbbb", "#MasalaDosa street", 9000, { paid: true }), video("ccccccccccc", "My new car", 99999),
  video("ddddddddddd", "masala dosa wide", 88888, { wide: true }), video("eeeeeeeeeee", "masala dosa long", 77777, { duration: "PT3M20S" }),
  video("fffffffffff", "masala dosa locked", 66666, { embeddable: false }), video("ggggggggggg", "masala dosa kids", 55555, { kids: true }),
];
const youtube = createServer((request, response) => {
  const url = new URL(request.url!, "http://x");
  asked.push({ path: url.pathname, params: url.searchParams, key: request.headers["x-goog-api-key"] });
  const items = url.pathname === "/videos" ? VIDEOS : url.searchParams.get("q") === "masala dosa" ? VIDEOS.map((v) => ({ id: { videoId: v.id } })) : [];
  response.setHeader("Content-Type", "application/json").end(JSON.stringify({ items }));
});
await new Promise<void>((go) => youtube.listen(0, "127.0.0.1", go));
after(() => youtube.close());

process.env.PGLITE_DIR = "memory://";
process.env.DATABASE_URL = "";
process.env.WEATHER = "off";
process.env.CATALOGUE_SECONDS = "0";
process.env.ADMIN_EMAILS = "boss@test.dev, Second@Test.dev";
process.env.YOUTUBE_BASE_URL = `http://127.0.0.1:${(youtube.address() as any).port}`;
delete process.env.YOUTUBE_API_KEY;

const { createUser, createToken, userByToken } = await import("../lib/auth.ts");
const shop = await import("../lib/commerce.ts");
const creators = await import("../lib/creators.ts");
const taste = await import("../lib/taste.ts");
const { q } = await import("../lib/db.ts");

let n = 0;
async function person(profile: object = {}, email = `c${++n}@test.dev`) {
  const id = await createUser(email, "test-password-1", { diet: "nonveg", city: "Pune", name: `Person ${++n}`, allergens: [], ...profile });
  return userByToken(await createToken(id));
}
type User = Awaited<ReturnType<typeof person>>;
const code = (expected: string) => (error: any) => error.code === expected || assert.fail(`${error.code}: ${error.message}`);
const dishWhere = async (where: string, city = "Pune") => (await q(`select d.* from dishes d join restaurants r on r.id=d.restaurant_id where r.city=$1 and r.is_open and ${where} order by d.id limit 1`, [city]))[0];
let reel = 0;
const post = (dish: any, more: object = {}) => ({ url: `https://www.instagram.com/reel/Test${++reel}xyz/?igsh=track`, handle: "@some.creator", dish_id: dish.id, line: "Crisp and hot", paid: false, ...more });
const feed = async (user: User, o: object = {}) => (await taste.crave(user, o)).dishes;
const boss = await person({}, "boss@test.dev");
const live = async (by: User, dish: any, more: object = {}) => {
  const { id } = await creators.addPost(by, post(dish, more));
  await creators.reviewPost(boss, id, true);
  return id;
};

test("today's special is first, the same for everyone in the city, and never breaks a rule", async () => {
  const [a, b] = [await person(), await person()];
  const [first] = await feed(a);
  assert.ok(first.special);
  assert.equal((await feed(b))[0].dish_id, first.dish_id);
  assert.equal((await feed(a)).filter((d) => d.dish_id === first.dish_id).length, 1, "it is not repeated further down");
  assert.ok(!(await feed(a, { craving: "Spicy" })).some((d) => d.special));
  assert.equal((await taste.recommend(a)).specials[0].dish_id, first.dish_id, "Genie names the same dish");
  for (const profile of [{ diet: "jain" }, { diet: "veg", allergens: ["dairy", "gluten"] }]) {
    const [d] = await feed(await person(profile));
    assert.ok(d.special && d.veg_type === "veg" && !d.allergens.some((x) => (profile.allergens ?? []).includes(x)));
    if (profile.diet === "jain") assert.ok(d.jain_friendly);
  }
});

test("a post shows only after a reviewer approves it, and only a reviewer can", async () => {
  const creator = await person(), viewer = await person(), dish = await dishWhere("d.veg_type='veg'");
  const { id } = await creators.addPost(creator, post(dish));
  const shown = async () => (await feed(viewer)).some((d) => d.post?.id === id);
  assert.equal(await shown(), false);
  await assert.rejects(creators.reviewPost(creator, id, true), code("NOT_A_REVIEWER"));
  assert.deepEqual((await creators.creatorPage(creator)).review, []);
  assert.ok((await creators.creatorPage(boss)).review.some((p: any) => p.id === id));
  await creators.reviewPost(boss, id, true);
  assert.equal(await shown(), true);
  await assert.rejects(creators.removePost(viewer, id), code("NOT_FOUND"));
  await creators.reviewPost(boss, id, false);
  assert.equal(await shown(), false);
  await assert.rejects(creators.reviewPost(boss, id, true), code("NOT_FOUND"), "taken down stays down");
});

test("paying never puts a dish in front of someone it is not safe for", async () => {
  const creator = await person(), dish = await dishWhere("d.allergens @> '[\"peanut\"]' and d.veg_type='veg'");
  const id = await live(creator, dish, { paid: true, brand: "Big Brand" });
  const has = async (user: User) => (await feed(user)).find((d) => d.post?.id === id);
  assert.equal((await has(await person()))?.post?.brand, "Big Brand");
  assert.equal(await has(await person({ allergens: ["peanut"] })), undefined);
  assert.equal(await has(await person({ city: "Delhi" })), undefined);
  assert.equal((await taste.crave(await person(), {}, ["peanut"])).dishes.some((d) => d.post?.id === id), false, "an allergy said in chat counts too");
  await q("update dishes set allergens='[\"dairy\"]' where id=$1", [dish.id]);
  assert.equal(await has(await person({ allergens: ["dairy"] })), undefined, "the dish as it is now decides, not as it was when posted");
});

test("a paid post must name the brand, and must say whether it is paid", async () => {
  const creator = await person(), dish = await dishWhere("true");
  await assert.rejects(creators.addPost(creator, post(dish, { paid: true })), /Name the brand/);
  await assert.rejects(creators.addPost(creator, post(dish, { paid: true, brand: "  " })), /Name the brand/);
  await assert.rejects(creators.addPost(creator, post(dish, { paid: undefined })), /brand paid/);
});

test("only real Instagram and YouTube video links are taken, each once", async () => {
  const creator = await person(), dish = await dishWhere("true");
  for (const url of ["javascript:alert(1)", "http://www.instagram.com/reel/Abcdef1/", "https://instagram.com.evil.test/reel/Abcdef1/", "https://evil.test/https://www.instagram.com/reel/Abcdef1/",
    "https://www.instagram.com/someone/", "https://www.youtube.com/watch?v=aaaaaaaaaaa", "https://www.youtube.com/shorts/short"]) {
    await assert.rejects(creators.addPost(creator, post(dish, { url })), /Paste the link/, url);
  }
  await creators.addPost(creator, post(dish, { url: "https://instagram.com/some.creator/reels/Once123/?utm=1" }));
  await assert.rejects(creators.addPost(await person(), post(dish, { url: "https://www.instagram.com/reel/Once123" })), code("ALREADY_POSTED"));
  await creators.addPost(creator, post(dish, { url: "https://m.youtube.com/shorts/aaaaaaaaaaa?feature=share" }));
  const urls = (await creators.creatorPage(creator)).mine.map((p: any) => p.url);
  assert.deepEqual(urls, ["https://www.youtube.com/shorts/aaaaaaaaaaa", "https://www.instagram.com/reel/Once123/"]);
  await assert.rejects(creators.addPost(creator, post({ id: "D9999999" })), code("UNKNOWN_DISH"));
});

test("a creator sees real people only: not themselves, not test accounts, and no small numbers", async () => {
  const creator = await person(), dish = await dishWhere("d.price < 500 and d.veg_type='veg'", "Pune");
  const id = await live(creator, dish);
  const numbers = async () => { const p = (await creators.creatorPage(creator)).mine.find((x: any) => x.id === id)!; return [p.opened, p.ordered]; };
  await creators.seen(creator, id, "open");
  await creators.seen(await person({}, "eval-1@eval.invalid"), id, "open");
  assert.deepEqual(await numbers(), ["0", "0"]);
  const buy = async (user: User) => {
    await shop.addToCart(user, { dish_id: dish.id, quantity: 1 });
    await shop.placeOrder(user, (await shop.previewOrder(user)).confirmation_id);
  };
  for (let i = 0; i < 5; i++) {
    if (i === 4) assert.deepEqual(await numbers(), ["fewer than 5", "fewer than 5"]);
    const user = await person();
    if (i === 0) await buy(user); // before seeing the post, so this one does not count
    await creators.seen(user, id, "open");
    await creators.seen(user, id, "open");
    await creators.seen(user, id, "add");
    if (i > 0) await buy(user);
  }
  assert.deepEqual(await numbers(), ["5", "fewer than 5"]);
});

test("trending Shorts are YouTube's most viewed, upright, short and about the dish", async () => {
  const user = await person({ city: "Mumbai" });
  assert.ok(!(await feed(user)).some((d) => d.trend) && !asked.length, "without a key nothing is asked");
  process.env.YOUTUBE_API_KEY = "test-key";
  const hot = (await feed(user)).filter((d) => d.trend);
  assert.equal(hot.length, 1);
  assert.match(hot[0].name, /Masala Dosa/);
  assert.deepEqual(hot[0].trend, { about: "masala dosa", id: "bbbbbbbbbbb", channel: "Channel b", views: 9000, paid: true });
  assert.ok(asked.every((a) => a.key === "test-key" && !a.params.has("key")));
  assert.equal(asked.filter((a) => a.path === "/search").length, 12);
  await feed(user);
  assert.equal(asked.length, 13, "the answer is kept, so 100 searches a day are enough");
  assert.equal((await feed(await person({ city: "Mumbai" }), { saved: true })).length, 0);
});
