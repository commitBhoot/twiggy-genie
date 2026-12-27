// What this person and this city like, worked out from real orders. Every dish offered here comes out of search(),
// so diet, allergies and opening status are already enforced: ranking can only reorder safe dishes.
import type { User } from "./auth.ts";
import { charges, CUISINES, search, type SearchFilters } from "./commerce.ts";
import { remember } from "./cache.ts";
import { livePosts, type Post } from "./creators.ts";
import { q } from "./db.ts";
import { busyChance, fairPrice } from "./demand.ts";
import { AppError } from "./errors.ts";
import { shows, trending, type Short } from "./shorts.ts";
import { baseName } from "./rank.ts";

export const CRAVINGS = ["Spicy", "Cheesy", "Crunchy", "Comfort food", "Sweet", "Light", "Filling", "Street food", "Something new"] as const;
export type Craving = (typeof CRAVINGS)[number];

/** Texture and mood of each dish. The dataset has none of this: these are our own descriptions, never used for allergies. */
const DNA: Record<string, string> = {
  "Chettinad Chicken": "filling", "Idli Sambar": "light comfort", "Lemon Rice": "light", "Masala Dosa": "crunchy filling", "Medu Vada": "crunchy",
  "Mysore Masala Dosa": "crunchy filling", "Rava Upma": "light comfort", "Chilli Paneer": "cheesy", "Egg Fried Rice": "filling", "Kung Pao Chicken": "crunchy",
  "Schezwan Fried Rice": "filling", "Veg Hakka Noodles": "comfort filling", "Veg Manchurian": "crunchy", "Egg Biryani": "filling", "Hyderabadi Chicken Biryani": "filling comfort",
  "Mutton Biryani": "filling comfort", "Paneer Biryani": "filling cheesy", "Veg Dum Biryani": "filling comfort", "Bhel Puri": "crunchy light", "Chicken Kathi Roll": "filling",
  Dabeli: "comfort", "Pani Puri": "crunchy light", "Pav Bhaji": "comfort filling", "Vada Pav": "crunchy comfort", "Grilled Chicken Bowl": "light filling",
  "Millet Khichdi": "light comfort", "Paneer Tikka Salad": "light cheesy", "Quinoa Salad": "light", "Sprouts Chaat": "light crunchy", "Chocolate Brownie": "sweet comfort",
  "Fruit Custard": "sweet light", "Gulab Jamun": "sweet comfort", "Peanut Chikki": "sweet crunchy", Rasmalai: "sweet", "Aloo Paratha": "comfort filling",
  "Butter Chicken": "comfort filling", "Chole Bhature": "crunchy filling", "Dal Makhani": "comfort", "Jeera Rice": "light", "Kadai Paneer": "cheesy filling",
  "Paneer Butter Masala": "cheesy comfort", "Rogan Josh": "filling", "Crab Masala": "filling", "Fish Fry": "crunchy", "Prawn Curry": "comfort", "Veg Thali": "filling comfort",
};
const tags = (name: string) => (DNA[baseName(name)] ?? "").split(" ").filter(Boolean);

const SLOTS = [
  { from: 5, name: "Breakfast", cuisines: ["South Indian", "Healthy"] },
  { from: 11, name: "Lunch", cuisines: ["North Indian", "Biryani", "Healthy"] },
  { from: 16, name: "Snacks", cuisines: ["Street Food", "Desserts"] },
  { from: 19, name: "Dinner", cuisines: ["Biryani", "North Indian", "Chinese"] },
  { from: 23, name: "Late night", cuisines: ["Street Food", "Chinese", "Desserts"] },
];
const indiaHour = (at: Date) => (at.getUTCHours() + (at.getUTCMinutes() + 30 >= 60 ? 6 : 5)) % 24;
export const slotAt = (at: Date) => SLOTS.findLast((s) => indiaHour(at) >= s.from) ?? SLOTS.at(-1)!;

type Bought = { name: string; cuisine: string; spice: number; quantity: number; weight: number; slot: string };

/** What the user's own orders say. Recent orders count more: the weight halves every 30 days. */
export async function tasteProfile(user: User, now = new Date()) {
  const orders = await q(`select items, total, placed_at from orders where user_id=$1 and cancelled_at is null
    and placed_at > coalesce((select taste_since from users where id=$1), '-infinity') order by placed_at desc limit 100`, [user.id]);
  // dishes a friend added to a group order say nothing about this user
  const mine = orders.flatMap((o) => o.items.filter((i: any) => !i.for).map((i: any) => ({ ...i, at: new Date(o.placed_at) })));
  const facts = new Map((mine.length
    ? await q("select d.id, d.name, d.spice_level, r.cuisine from dishes d join restaurants r on r.id = d.restaurant_id where d.id = any($1)", [mine.map((i) => i.dish_id)])
    : []).map((d) => [d.id, d]));
  const bought: Bought[] = mine.flatMap((i) => {
    const d = facts.get(i.dish_id);
    const age = (now.getTime() - i.at.getTime()) / 86400_000;
    return d ? [{ name: baseName(d.name), cuisine: d.cuisine, spice: d.spice_level, quantity: i.quantity, weight: 0.5 ** (age / 30), slot: slotAt(i.at).name }] : [];
  });
  const total = bought.reduce((sum, b) => sum + b.weight, 0);
  const shares = (key: (b: Bought) => string, from = bought) => {
    const sums = new Map<string, number>();
    for (const b of from) sums.set(key(b), (sums.get(key(b)) ?? 0) + b.weight);
    return [...sums].sort((a, b) => b[1] - a[1]);
  };
  const slot = slotAt(now).name;
  return {
    orders: orders.length,
    evidence: orders.length === 0 ? "none" : orders.length < 3 ? "a little" : orders.length < 10 ? "some" : "a lot",
    cuisines: shares((b) => b.cuisine).map(([name, w]) => ({ name, share: Math.round((100 * w) / total) })),
    favourites: shares((b) => b.name).slice(0, 3).map(([name]) => name),
    average_spice: total ? Math.round((10 * bought.reduce((s, b) => s + b.spice * b.weight, 0)) / total) / 10 : null,
    average_order: orders.length ? Math.round(orders.reduce((s, o) => s + o.total, 0) / orders.length) : null,
    usual_now: shares((b) => b.name, bought.filter((b) => b.slot === slot))[0]?.[0] ?? null,
    tried: [...new Set(bought.map((b) => b.name))],
  };
}
export type Taste = Awaited<ReturnType<typeof tasteProfile>>;

export async function forgetTaste(user: User) {
  await q("delete from dish_votes where user_id=$1", [user.id]);
  await q("update users set taste_since = now() where id=$1", [user.id]);
}

/** Save (true) or skip (false) a dish; null takes the vote back. Only ranks dishes, never lets an unsafe one in. */
export async function vote(user: User, dishId: string, liked: boolean | null) {
  if (liked === null) await q("delete from dish_votes where user_id=$1 and dish_id=$2", [user.id, dishId]);
  else {
    const done = await q(`insert into dish_votes(user_id, dish_id, liked) select $1, id, $3 from dishes where id=$2
      on conflict (user_id, dish_id) do update set liked = excluded.liked, at = now() returning 1`, [user.id, dishId, liked]);
    if (!done.length) throw new AppError("Unknown dish", 404, "UNKNOWN_DISH");
  }
}

type Vote = { dish_id: string; name: string; liked: boolean; recent: boolean };
const votesOf = (user: User) => q<Vote>(`select v.dish_id, d.name, v.liked, v.at > now() - interval '7 days' as recent
  from dish_votes v join dishes d on d.id = v.dish_id where v.user_id=$1`, [user.id]);

/** Fewer people than this and a "trend" could be one customer, so it is not shown. */
export const MIN_PEOPLE = 5;

/** Dishes several different people in the city ordered at this time of day in the last 30 days. Test accounts do not count. */
export async function cityTrends(city: string, now = new Date()) {
  // shortcut: reads up to 5000 recent orders; keep running totals once a city passes that
  const orders = await q(`select o.user_id, o.items, o.placed_at from orders o
    join restaurants r on r.id = o.restaurant_id join users u on u.id = o.user_id
    where r.city=$1 and o.cancelled_at is null and o.placed_at > now() - interval '30 days' and u.email not like '%@eval.invalid'
    order by o.placed_at desc limit 5000`, [city]);
  const slot = slotAt(now).name;
  const people = new Map<string, Set<number>>();
  for (const o of orders) {
    if (slotAt(new Date(o.placed_at)).name !== slot) continue;
    for (const i of o.items) {
      const name = baseName(i.name);
      if (!people.has(name)) people.set(name, new Set());
      people.get(name)!.add(o.user_id);
    }
  }
  const dishes = [...people].filter(([, who]) => who.size >= MIN_PEOPLE).map(([name, who]) => ({ name, people: who.size }))
    .sort((a, b) => b.people - a.people).slice(0, 5);
  return { city, slot, dishes, note: dishes.length ? "" : `Not enough real orders in ${city} at this time of day to call anything popular yet.` };
}

const trends = remember<Awaited<ReturnType<typeof cityTrends>>>(() => 300);
/** What is popular, worked out at most once in 5 minutes per city: every opening of the app asks for it. */
export const popularNow = (city: string, now = new Date()) => trends(`${city} ${slotAt(now).name}`, () => cityTrends(city, now));

type Weather = { temperature: number; raining: boolean };
const skies = new Map<string, { until: number; weather: Promise<Weather | null> }>();
/** Current weather in the city centre from Open-Meteo. Sends no user data. Optional: any failure just means no weather. */
function cityWeather(user: User): Promise<Weather | null> {
  if (process.env.WEATHER === "off") return Promise.resolve(null);
  const known = skies.get(user.city);
  if (known && known.until > Date.now()) return known.weather;
  const weather = (async () => {
    const [at] = await q("select round(avg(lat)::numeric, 2)::float8 as lat, round(avg(lng)::numeric, 2)::float8 as lng from restaurants where city=$1", [user.city]);
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${at.lat}&longitude=${at.lng}&current=temperature_2m,precipitation`, { signal: AbortSignal.timeout(1500) });
    const { current } = await response.json() as any;
    return typeof current?.temperature_2m === "number" ? { temperature: Math.round(current.temperature_2m), raining: current.precipitation > 0 } : null;
  })().catch(() => null);
  skies.set(user.city, { until: Date.now() + 30 * 60_000, weather });
  return weather;
}

type Offer = Awaited<ReturnType<typeof search>>["results"][number]["dishes"][number] & { restaurant_id: string; restaurant_name: string; cuisine: string; fair: number | null };

/** A small daily shuffle, the same all day for one user, so tomorrow's picks differ without looking random today. */
function shuffle(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) / 2 ** 32;
}

/** The model's view of this city's demand: 0 to 1 for a dish, and the two cuisines that stay busiest there. */
function cityDemand(city: string, prices: number[]) {
  const sorted = [...prices].sort((a, b) => a - b);
  const typical = CUISINES.map((cuisine) => ({ cuisine, busy: busyChance(city, cuisine, 0.5) })).sort((a, b) => b.busy - a.busy);
  const known = new Map<string, number>();
  return {
    busiest: typical.slice(0, 2).map((c) => c.cuisine),
    of(cuisine: string, price: number) {
      const rank = Math.round((20 * sorted.findLastIndex((p) => p <= price)) / Math.max(1, sorted.length - 1)) / 20;
      const key = `${cuisine}${rank}`;
      if (!known.has(key)) known.set(key, busyChance(city, cuisine, rank));
      return known.get(key)!;
    },
  };
}

/** How well a dish suits this person, this hour, this weather and this city, with the reasons that really counted. */
function judge(d: Offer, user: User, taste: Taste, slot: { name: string; cuisines: string[] }, weather: Weather | null, popular: Map<string, number>, demand: ReturnType<typeof cityDemand>, day: string, votes: Vote[]) {
  const name = baseName(d.name);
  const reasons: string[] = [];
  const share = taste.cuisines.find((c) => c.name === d.cuisine)?.share ?? 0;
  const known = taste.tried.includes(name);
  let personal = share / 100;
  if (known) { personal += 0.4; reasons.push("You have ordered this before"); }
  else if (share >= 25) reasons.push(`You often order ${d.cuisine}`);
  const said = votes.filter((v) => baseName(v.name) === name);
  if (said.some((v) => v.liked)) { personal += 0.3; reasons.push(`You saved ${name}`); }
  else if (said.length) personal -= 0.4;
  if (taste.average_spice !== null) personal += 0.3 * (1 - Math.abs(d.spice_level - taste.average_spice) / 5);
  const liked = new Set(taste.favourites.flatMap(tags));
  const similar = tags(name).filter((t) => liked.has(t));
  personal += 0.1 * similar.length;
  let context = 0;
  if (slot.cuisines.includes(d.cuisine)) { context += 0.3; reasons.push(`Suits ${slot.name.toLowerCase()}`); }
  if (weather?.raining && tags(name).some((t) => t === "crunchy" || t === "comfort")) { context += 0.2; reasons.push(`Raining in ${user.city} now`); }
  if (weather && weather.temperature >= 35 && tags(name).includes("light")) { context += 0.2; reasons.push(`Light, for ${weather.temperature}°C`); }
  const crowd = popular.get(name) ?? 0;
  if (crowd) { context += 0.2; reasons.push(`${crowd} people in ${user.city} ordered it this month`); }
  context += 0.3 * demand.of(d.cuisine, d.price); // the model is only a little better than chance, so it nudges and never decides
  const quality = (d.rating - 3) / 2 + (1 - Math.min(d.eta_minutes, 90) / 90) * 0.3;
  if (d.rating >= 4.5) reasons.push(`Rated ${d.rating}`);
  if (demand.busiest.includes(d.cuisine)) reasons.push(`${d.cuisine} places stay busy in ${user.city}`);
  return { d, name, known, similar, personal, reasons, quality, score: personal + context + 0.5 * quality + 0.1 * shuffle(`${user.id}${day}${d.dish_id}`) };
}

const FITS: Record<Craving, (d: Offer, taste: Taste) => boolean> = {
  Spicy: (d) => d.spice_level >= 4, Cheesy: (d) => tags(d.name).includes("cheesy"), Crunchy: (d) => tags(d.name).includes("crunchy"),
  "Comfort food": (d) => tags(d.name).includes("comfort"), Sweet: (d) => tags(d.name).includes("sweet"), Light: (d) => tags(d.name).includes("light"),
  Filling: (d) => tags(d.name).includes("filling"), "Street food": (d) => d.cuisine === "Street Food",
  "Something new": (d, taste) => !taste.tried.includes(baseName(d.name)) && !taste.cuisines.some((c) => c.name === d.cuisine && c.share >= 25),
};

type Judged = ReturnType<typeof judge>;
const show = (kind: string, j: Judged, reasons = j.reasons) => {
  const { fair: _, ...dish } = j.d;
  return { kind, ...dish, reasons: reasons.slice(0, 3) };
};
// one size of each dish is enough
const distinct = (list: Judged[]) => list.filter((j, i) => list.findIndex((other) => other.name === j.name) === i);
const payable = (d: Offer) => { const c = charges(d.price); return d.price + c.delivery_fee + c.packaging_fee + c.taxes; };

/** Every dish this user can safely order now, best first. */
async function judgeAll(user: User, extra: string[], now: Date, max_price?: number) {
  const [found, taste, trends, weather, bands, votes] = await Promise.all([
    search(user, { limit: 1000, dishes_each: 1000 }, extra), tasteProfile(user, now), popularNow(user.city, now), cityWeather(user),
    q<{ id: string; price_band: number }>("select id, price_band from restaurants where city=$1", [user.city]), votesOf(user),
  ]);
  const slot = slotAt(now);
  const popular = new Map(trends.dishes.map((d) => [d.name, d.people]));
  const day = new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const band = new Map(bands.map((r) => [r.id, r.price_band]));
  const offers: Offer[] = found.results.flatMap((r) => r.dishes.map((d) => ({ ...d, restaurant_id: r.restaurant_id, restaurant_name: r.name, cuisine: r.cuisine, fair: fairPrice(baseName(d.name), user.city, band.get(r.restaurant_id)!) })));
  const demand = cityDemand(user.city, offers.map((d) => d.price));
  const judged = offers.filter((d) => max_price === undefined || payable(d) <= max_price)
    .map((d) => judge(d, user, taste, slot, weather, popular, demand, day, votes)).sort((a, b) => b.score - a.score);
  return { found, taste, weather, votes, slot, offers, judged, day };
}

const bargain = (j: Judged) => {
  const saving = Math.round((j.d.fair ?? 0) - j.d.price);
  return saving >= 0.1 * j.d.price ? [`About ₹${saving} less than usual for this dish here`] : [];
};
/** One well rated dish below its usual price, the same all day for everyone in the city whose rules allow it. */
function todaysSpecial(judged: Judged[], city: string, day: string) {
  const good = judged.filter((j) => j.d.rating >= 4.3 && bargain(j).length);
  const turn = (j: Judged) => shuffle(`${city}${day}${j.d.dish_id}`);
  const j = (good.length ? good : judged).toSorted((a, b) => (good.length ? 0 : b.d.rating - a.d.rating) || turn(b) - turn(a))[0];
  return j && show("Today's special", j, [...bargain(j), `Rated ${j.d.rating}`]);
}

type CraveCard = ReturnType<typeof show> & { saved: boolean; special?: boolean; post?: Omit<Post, "dish_id">; trend?: Short };
/**
 * The dishes for a craving, best first, without what was skipped this week. `saved` shows only saved dishes that can be ordered now.
 * `filters` are those of the restaurant search, but `min_rating` is about the dish.
 * `reels` shows only dishes that a video is about. Five trending ones, then creators. The video itself is not shown: its words are quoted, the restaurant, dish, photo and price are ours.
 * Today's special comes first. Creator posts and trending Shorts go in between, and only on dishes that already passed this person's rules.
 */
export async function crave(user: User, { craving, saved, reels, filters }: { craving?: Craving; saved?: boolean; reels?: boolean; filters?: SearchFilters } = {}, extra: string[] = [], now = new Date()): Promise<{ dishes: CraveCard[] }> {
  const [{ judged, taste, votes, day }, match, posts, trends] = await Promise.all([judgeAll(user, extra, now),
    filters && search(user, { ...filters, min_rating: undefined, limit: 1000, dishes_each: 1000 }, extra), saved ? [] : livePosts(user.city), saved ? [] : trending()]);
  const liked = new Set(votes.filter((v) => v.liked).map((v) => v.dish_id));
  const skipped = new Set(votes.filter((v) => !v.liked && v.recent).map((v) => v.dish_id));
  const matching = match && new Set(match.results.flatMap((r) => r.dishes.map((d) => d.dish_id)));
  const passes = (d: { dish_id: string; rating: number }) => (!matching || matching.has(d.dish_id)) && d.rating >= (filters?.min_rating ?? 0);
  const all = judged.filter((j) => (saved ? liked.has(j.d.dish_id) : !skipped.has(j.d.dish_id) && (!craving || FITS[craving](j.d, taste))));
  const fits = all.filter((j) => passes(j.d));
  const card = (j: Judged) => ({ ...show(craving ?? j.d.cuisine, j, [...bargain(j), ...j.reasons]), saved: liked.has(j.d.dish_id) });
  if (saved) return { dishes: fits.map(card) };

  const best = !craving && !reels && todaysSpecial(all, user.city, day); // the same dish whatever the filters
  const post = posts.find((p) => best && p.dish_id === best.dish_id);
  const special = best && passes(best) ? [{ ...best, saved: liked.has(best.dish_id), special: true, ...(post && { post: { ...post, dish_id: undefined } }) }] : [];
  const shown = new Set(special.map((d) => d.dish_id));
  const take = (j: Judged | undefined) => (j && !shown.has(j.d.dish_id) && shown.add(j.d.dish_id) ? [card(j)] : []);
  // creators first, so that a trending video never takes the dish someone made a post about
  const made: CraveCard[] = [];
  for (const { dish_id, ...post } of posts) {
    if (made.length === 5) break;
    made.push(...take(fits.find((j) => j.d.dish_id === dish_id)).map((d) => ({ ...d, post })));
  }
  const hot: CraveCard[] = [];
  const kitchens = new Set<string>();
  const used = new Set<string>();
  for (const trend of trends) {
    if (hot.length === (reels ? 5 : 3)) break;
    if (used.has(trend.about)) continue;
    const able = fits.filter((j) => !shown.has(j.d.dish_id) && shows(trend, { name: j.name, veg_type: j.d.veg_type }))
      .sort((a, b) => Number(baseName(b.name).toLowerCase() === trend.about) - Number(baseName(a.name).toLowerCase() === trend.about)); // a masala dosa before a Mysore masala dosa
    const j = able.find((x) => !kitchens.has(x.d.restaurant_name)) ?? able[0]; // a different restaurant for each video while there are any
    if (!j) continue;
    kitchens.add(j.d.restaurant_name);
    used.add(trend.about);
    hot.push(...take(j).map((d) => ({ ...d, trend })));
  }
  if (reels) return { dishes: [...hot, ...made] };
  const between = Array.from({ length: 5 }, (_, i) => [...hot.slice(i, i + 1), ...made.slice(i, i + 1)]).flat();
  const plain = distinct(fits).filter((j) => !shown.has(j.d.dish_id)).slice(0, 20).map(card);
  // two ordinary dishes, then one with a video
  const dishes: CraveCard[] = [...special];
  while (plain.length || between.length) dishes.push(...plain.splice(0, 2), ...between.splice(0, 1));
  return { dishes };
}

/**
 * Without a craving: three daily picks (Comfort, Discovery, Smart value) and the best dish of each cuisine.
 * With one: the best matches for it. Prices include fees, so a pick never goes over the budget it was chosen for.
 */
export async function recommend(user: User, { craving, max_price }: { craving?: Craving; max_price?: number } = {}, extra: string[] = [], now = new Date()) {
  const { found, taste, weather, slot, offers, judged, day } = await judgeAll(user, extra, now, max_price);
  const context = { slot: slot.name, weather, evidence: taste.evidence, note: found.results.length ? "" : found.note };
  if (craving) return { title: `${craving} in ${user.city}`, ...context, picks: distinct(judged.filter((j) => FITS[craving](j.d, taste))).slice(0, 8).map((j) => show(craving, j)), specials: [] };

  const budget = max_price ?? user.budget ?? 250;
  const affordable = judged.filter((j) => payable(j.d) <= budget);
  const pool = affordable.length ? affordable : judged;
  const picks: ReturnType<typeof show>[] = [];
  const add = (kind: string, choice: Judged | undefined, reasons?: string[]) => { if (choice) picks.push(show(kind, choice, reasons ?? choice.reasons)); };
  const free = (j: Judged) => !picks.some((p) => baseName(p.name) === j.name);
  add(taste.orders ? "Comfort pick" : "Good start", pool[0]);
  // new to them, yet sharing something with what they already like
  const fresh = pool.filter((j) => free(j) && !j.known).sort((a, b) => b.similar.length - a.similar.length || b.quality + b.score / 4 - a.quality - a.score / 4)
    .find((j) => j.d.cuisine !== picks[0]?.cuisine);
  add("Discovery pick", fresh, fresh && [taste.orders ? "You have not tried this here" : "A different cuisine", ...(fresh.similar.length ? [`${fresh.similar[0][0].toUpperCase()}${fresh.similar[0].slice(1)}, like ${taste.favourites[0]}`] : []), `Rated ${fresh.d.rating}`]);
  // good value is a price below what this dish usually costs here, not just a cheap dish
  const worth = (j: Judged) => j.quality - payable(j.d) / budget + (j.d.fair ? (j.d.fair - j.d.price) / j.d.fair : 0);
  const value = affordable.filter((j) => free(j) && tags(j.name).includes("filling"))
    .sort((a, b) => worth(b) - worth(a))[0];
  const saving = value ? Math.round((value.d.fair ?? 0) - value.d.price) : 0;
  add("Smart value pick", value, value && [`₹${payable(value.d)} in all, within ₹${budget}`, saving >= 0.1 * value.d.price ? `About ₹${saving} less than usual for this dish here` : "Filling", `Rated ${value.d.rating}`]);
  const specials = distinct([...new Set(offers.map((d) => d.cuisine))].flatMap((cuisine) => judged.filter((j) => j.d.cuisine === cuisine).sort((a, b) => b.quality - a.quality)[0] ?? []))
    .map((j) => show(j.d.cuisine, j, [`Best rated and quickest ${j.d.cuisine} dish near you now`]));
  const special = todaysSpecial(judged, user.city, day);
  return { title: `${slot.name} in ${user.city}`, ...context, picks, specials: [...(special ? [special] : []), ...specials] };
}
