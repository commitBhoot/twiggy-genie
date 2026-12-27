import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { User } from "./auth.ts";
import { remember } from "./cache.ts";
import { q } from "./db.ts";
import { AppError } from "./errors.ts";
import { blockReason, HIGH_VALUE, statedAllergens, stricter, wishedAllergens, wishes, type Dish } from "./guard.ts";
import { baseName, oneSlip, rank } from "./rank.ts";

const CONFIRM_MINUTES = 5;

export type Restaurant = {
  id: string; name: string; city: string; cuisine: string; lat: number; lng: number;
  rating: number; open_hours: string; is_open: boolean; price_band: number;
};

// description is deliberately never selected: it holds prompt injections
const R = "id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band";

/**
 * Every restaurant and dish, kept in memory for browsing, so a change can take this long to show.
 * The cart, preview and order never use it: they read price, allergens and opening from the database.
 */
const catalogue = remember<{ restaurants: Map<string, Restaurant>; dishes: Map<string, Dish[]> }>(() => Number(process.env.CATALOGUE_SECONDS ?? 30));
const readCatalogue = () => catalogue("all", async () => {
  const [restaurants, all] = await Promise.all([q<Restaurant>(`select ${R} from restaurants order by id`), q<Dish>("select * from dishes order by id")]);
  const dishes = new Map<string, Dish[]>(restaurants.map((r) => [r.id, []]));
  for (const d of all) dishes.get(d.restaurant_id)?.push(d);
  return { restaurants: new Map(restaurants.map((r) => [r.id, r])), dishes };
});

export function travelMinutes(user: Pick<User, "lat" | "lng">, r: Pick<Restaurant, "lat" | "lng">) {
  const rad = Math.PI / 180;
  const a = Math.sin(((r.lat - user.lat) * rad) / 2) ** 2
    + Math.cos(user.lat * rad) * Math.cos(r.lat * rad) * Math.sin(((r.lng - user.lng) * rad) / 2) ** 2;
  const km = 12742 * Math.asin(Math.sqrt(a));
  return Math.ceil((km / 20) * 60); // 20 km/h city riding
}

/** Plain reasons a dish fits this user and request, computed from data rather than written by a model. */
function matchReasons(d: Dish, eta: number, user: User, avoid: string[], f: SearchFilters) {
  const reasons = [f.max_price ? `₹${d.price}, within ₹${f.max_price}` : "", f.max_eta_minutes ? `About ${eta} min, within ${f.max_eta_minutes}` : ""];
  if (user.diet === "jain" && d.jain_friendly) reasons.push("Jain friendly");
  else if ((user.diet === "veg" || f.veg_only) && d.veg_type === "veg") reasons.push("Vegetarian");
  for (const a of new Set([...user.allergens, ...avoid])) {
    if (d.allergens && !d.allergens.includes(a)) reasons.push(`No ${a.replace("_", " ")} declared`);
  }
  if (f.min_spice !== undefined || f.max_spice !== undefined) reasons.push(`Spice ${d.spice_level} of 5`);
  if (d.rating >= 4.5) reasons.push(`Rated ${d.rating}`);
  return reasons.filter(Boolean);
}

const dishView = (d: Dish, travel: number, user: User, avoid: string[] = [], f: SearchFilters = {}) => ({
  dish_id: d.id, name: d.name, price: d.price, veg_type: d.veg_type, jain_friendly: d.jain_friendly,
  spice_level: d.spice_level, allergens: d.allergens ?? [], allergens_known: d.allergens !== null, rating: d.rating, eta_minutes: d.prep_minutes + travel,
  reasons: matchReasons(d, d.prep_minutes + travel, user, avoid, f),
});

const restaurantView = (r: Restaurant) => ({
  restaurant_id: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating, is_open: r.is_open,
});

/** Assistants send names where an id belongs, so the refusal says where ids come from. */
const USE_IDS = "Use the restaurant_id or dish_id from search_restaurants";

export type SearchFilters = {
  query?: string; cuisine?: string; veg_only?: boolean; max_price?: number; min_rating?: number;
  max_eta_minutes?: number; min_spice?: number; max_spice?: number; exclude_allergens?: string[]; limit?: number;
  restaurant_id?: string; dishes_each?: number; sort?: "best" | "price";
};

export const CUISINES = ["South Indian", "North Indian", "Chinese", "Street Food", "Healthy", "Seafood", "Biryani", "Desserts"];

/** Open restaurants in the user's city that have at least one dish the user can safely eat and that passes the filters. */
export async function search(user: User, f: SearchFilters, extra: string[] = []) {
  // an unknown cuisine must not look like "no such food": the model once told a user nothing existed because it asked for "Indian"
  if (f.cuisine && !CUISINES.some((c) => c.toLowerCase() === f.cuisine!.toLowerCase())) {
    throw new AppError(`No cuisine called "${f.cuisine}". Use one of ${CUISINES.join(", ")}, or leave cuisine out`, 400, "UNKNOWN_CUISINE");
  }
  // "dairy free sweets", "jain food": said in the query, it counts as a rule and not as a word to match
  const said: string[] = [];
  const asked = (f.query ?? "").replace(/\b(?:no|without)\s+\S+|\S+[ -]free\b/gi, (rule) => {
    const named = statedAllergens(rule);
    said.push(...named);
    return named.length ? " " : rule;
  });
  const avoid = [...extra, ...(f.exclude_allergens ?? []), ...said];
  if (/\bjain\b/i.test(f.query ?? "")) user = { ...user, diet: stricter(user.diet, "jain") };
  else if (/(?<!\bnon[ -]?)\bvegetarian\b/i.test(f.query ?? "")) user = { ...user, diet: stricter(user.diet, "veg") };
  // shortcut: filters ~500 dishes per city in memory; push into SQL if the catalogue grows
  const known = await readCatalogue();
  if (f.restaurant_id) {
    const r = known.restaurants.get(f.restaurant_id);
    if (!r) throw new AppError(`No restaurant ${f.restaurant_id}. ${USE_IDS}`, 404, "NOT_FOUND");
    if (!r.is_open || r.city !== user.city) return { city: user.city, results: [], note: r.is_open ? `${r.name} is in ${r.city} and does not deliver to ${user.city}.` : `${r.name} is closed now.` };
  }
  const restaurants = [...known.restaurants.values()].filter((r) => r.city === user.city && r.is_open);
  let query = asked;
  // names look like "Spice House 64"; the number is the only thing telling branches apart, so it must match exactly
  const branch = /\b[a-z]+ [a-z]+ \d+\b/i.exec(query)?.[0].toLowerCase();
  const isBranch = branch && [...known.restaurants.values()].some((r) => r.name.replace(/ \d+$/, "").toLowerCase() === branch.replace(/ \d+$/, ""));
  if (isBranch) query = query.toLowerCase().replace(branch, " ");

  const places = new Map(restaurants
    .filter((r) => (!f.restaurant_id || r.id === f.restaurant_id) && (!isBranch || r.name.toLowerCase() === branch)
      && (!f.cuisine || r.cuisine.toLowerCase() === f.cuisine.toLowerCase()) && (!f.min_rating || r.rating >= f.min_rating))
    .map((r) => [r.id, { r, travel: travelMinutes(user, r) }]));
  if (isBranch && !places.size) return { city: user.city, results: [], note: `No open restaurant called "${branch}" in ${user.city}. Tell the user, and offer another one.` };

  const allowed = [...places.values()].flatMap((place) => known.dishes.get(place.r.id)!.flatMap((d) => {
    if (blockReason(d, user, avoid)) return [];
    const eta = d.prep_minutes + place.travel;
    const ok = (!f.veg_only || d.veg_type === "veg")
      && (f.max_price === undefined || d.price <= f.max_price)
      && (f.max_eta_minutes === undefined || eta <= f.max_eta_minutes)
      && (f.min_spice === undefined || d.spice_level >= f.min_spice)
      && (f.max_spice === undefined || d.spice_level <= f.max_spice);
    return ok ? [{ d, name: d.name, price: d.price, rating: d.rating, eta, restaurant: place.r.name, cuisine: place.r.cuisine, restaurantRating: place.r.rating }] : [];
  }));
  const ranked = rank(allowed, query);
  const exact = ranked.filter((x) => x.exact);
  const shown = exact.length ? exact : ranked.filter((x) => x.relevance > 0);
  if (f.sort === "price" || /\bcheapest\b/i.test(f.query ?? "")) {
    // the best matches first, or "cheapest masala dosa" would start with a cheap paneer masala from a dosa place
    shown.sort((a, b) => b.relevance.toFixed(1).localeCompare(a.relevance.toFixed(1)) || a.item.price - b.item.price);
  }

  // a Map keeps insertion order, so restaurants come out in the order of their best dish
  const groups = new Map<string, Dish[]>();
  for (const { item } of shown) groups.set(item.d.restaurant_id, [...(groups.get(item.d.restaurant_id) ?? []), item.d]);
  const results = [...groups].slice(0, f.limit ?? 6).map(([id, found]) => {
    const { r, travel } = places.get(id)!;
    return { ...restaurantView(r), match_count: found.length, dishes: found.slice(0, f.dishes_each ?? 5).map((d) => dishView(d, travel, user, avoid, f)) };
  });
  const note = !results.length
    ? "Nothing matched every filter. Try once more with fewer words or filters. If that is empty too, tell the user it is not available and offer something else."
    : exact.length ? "" : `Nothing matches "${f.query}" fully. These are the closest dishes. If the user named a dish and it is not here, do not add a substitute: say it is not available, offer one or two of these and ask.`;
  return { city: user.city, results, note };
}

export async function menu(user: User, restaurantId: string, extra: string[] = []) {
  const known = await readCatalogue();
  const r = known.restaurants.get(restaurantId);
  if (!r) throw new AppError(`No restaurant ${restaurantId}. ${USE_IDS}`, 404, "NOT_FOUND");
  const all = known.dishes.get(restaurantId)!;
  const safe = all.filter((d) => !blockReason(d, user, extra));
  const travel = travelMinutes(user, r);
  return {
    restaurant: restaurantView(r),
    delivers_to_you: r.city === user.city,
    dishes: safe.map((d) => dishView(d, travel, user, extra)),
    hidden_for_your_diet_or_allergies: all.length - safe.length,
  };
}

/** The three dishes most like `d`: a shared word in the name first, then the same restaurant, then the price. */
function closest<T extends Dish>(d: Dish, pool: T[]) {
  const words = baseName(d.name).toLowerCase().replace("masala", "").match(/[a-z]{4,}/g) ?? [];
  const alike = (x: Dish) => words.some((w) => baseName(x.name).toLowerCase().includes(w)) ? 0 : x.restaurant_id === d.restaurant_id ? 1 : 2;
  return distinct([...pool].sort((x, y) => alike(x) - alike(y) || Math.abs(x.price - d.price) - Math.abs(y.price - d.price)));
}
const distinct = <T extends Dish>(list: T[]) => list.filter((x, i) => list.findIndex((y) => baseName(y.name) === baseName(x.name)) === i).slice(0, 3);

/**
 * A wish in a chat message that only dishes with one of the user's own allergens can meet, with up to three of those
 * dishes and three safe ones like them. It only informs: nothing here changes a cart or an allergy.
 */
export async function allergyClash(user: User, message: string, extra: string[] = []) {
  const allergies = [...new Set([...user.allergens, ...extra])];
  const parts = wishes(message);
  if (!allergies.length || !parts.length) return null;
  const [known, lines] = await Promise.all([readCatalogue(), cartLines(user.id)]);
  const cart = lines.filter((l) => l.eater_id === user.id);
  const near = (d: Dish) => (cart.some((l) => l.id === d.id) ? 2 : cart.some((l) => l.restaurant_id === d.restaurant_id) ? 1 : 0);
  const here = [...known.restaurants.values()].filter((r) => r.is_open && r.city === user.city)
    .flatMap((r) => known.dishes.get(r.id)!.map((d) => ({ ...d, place: r }))).filter((d) => d.allergens && !blockReason({ ...d, allergens: [] }, user));
  const hits = (d: Dish) => d.allergens!.filter((a) => allergies.includes(a));
  for (const part of parts) {
    const text = ` ${part.toLowerCase().replace(/[^a-z]+/g, " ")} `;
    const said = text.trim().split(" ").map((w) => w.replace(/(?<=..[^s])s$/, ""));
    const runs = said.flatMap((_, i) => [1, 2, 3, 4].map((n) => said.slice(i, i + n).join("")));
    const names = new Map([...new Set(here.map((d) => baseName(d.name)))].map((n) => [n, n.toLowerCase().split(" ").map((w) => w.replace(/(?<=..[^s])s$/, "")).join("")]));
    const named = new Set([...names].filter(([, n]) => runs.some((r) => r === n || (n.length > 6 && r[0] === n[0] && oneSlip(r, n)))).map(([n]) => n));
    let pool = here.filter((d) => named.has(baseName(d.name)));
    pool = pool.filter((d) => !pool.some((o) => o.name.length > d.name.length && baseName(o.name) !== baseName(d.name) && baseName(o.name).includes(baseName(d.name))));
    let asked: string[] = [];
    const short = text.match(/\b(noodles|brownie|chikki|custard|manchurian|bhature|paratha|thali|kathi|upma|hakka|kung pao|bhel)s?\b/)?.[1];
    if (!pool.length && short) pool = here.filter((d) => d.name.toLowerCase().includes(short));
    const matches = (d: Dish, word: string) => d.name.toLowerCase().includes(word);
    pool = pool.filter((d) => hits(d).length);
    if (!pool.length) {
      const wished = wishedAllergens(part).filter((w) => allergies.includes(w.allergen));
      asked = wished.map((w) => w.allergen);
      pool = here.filter((d) => wished.some((w) => (w.food ? matches(d, w.word) : d.allergens!.includes(w.allergen))))
        .sort((x, y) => Number(wished.some((w) => matches(y, w.word))) - Number(wished.some((w) => matches(x, w.word))) || y.rating - x.rating);
    }
    // one safe dish that meets the wish is enough: Genie simply offers that one
    if (!pool.length || pool.some((d) => !hits(d).length)) continue;
    // already ticked off: they are talking about the dish in their cart
    if (cart.some((l) => l.accepted.length && pool.some((d) => d.id === l.id) && !hits(released(l, l.accepted)).length)) continue;
    const view = (d: (typeof here)[number]) => ({ ...dishView(d, travelMinutes(user, d.place), user, extra), restaurant_name: d.place.name });
    const options = distinct(pool.sort((x, y) => near(y) - near(x)));
    const allergens = asked.length ? asked : hits(options[0]);
    return {
      allergens, in_profile: allergens.every((a) => user.allergens.includes(a)),
      options: options.map((d) => ({ ...view(d), clash: hits(d) })),
      alternatives: closest(options[0], here.filter((d) => !hits(d).length)).map(view),
    };
  }
  return null;
}

/** One dish in full: whether this user can have it, every reason if not, and the closest dishes they can have. */
export async function dishDetails(user: User, dishId: string, extra: string[] = []) {
  const [d] = await q<Dish>("select * from dishes where id=$1", [dishId]);
  if (!d) throw new AppError(`No dish ${dishId}. ${USE_IDS}`, 404, "NOT_FOUND");
  const [r] = await q<Restaurant>(`select ${R} from restaurants where id=$1`, [d.restaurant_id]);
  const unsafe = blockReason(d, user, extra);
  const blocked = [
    unsafe && `${d.name} ${unsafe}`,
    !r.is_open && `${r.name} is closed`,
    r.city !== user.city && `${r.name} is in ${r.city} and does not deliver to ${user.city}`,
  ].filter((x): x is string => Boolean(x));
  const others = await q(`select d.*, r.lat, r.lng from dishes d join restaurants r on r.id = d.restaurant_id
    where r.city=$1 and r.is_open and d.id <> $2`, [user.city, d.id]);
  const alternatives = closest(d, others.filter((x) => !blockReason(x, user, extra)) as (Dish & Restaurant)[])
    .map((x) => dishView(x, travelMinutes(user, x), user, extra));
  return {
    dish: dishView(d, travelMinutes(user, r), user, extra), restaurant: restaurantView(r),
    allowed: !blocked.length, blocked_reasons: blocked, ingredients: null, alternatives,
  };
}

type Line = Dish & { quantity: number; accepted: string[]; eater_id: number; eater_name: string; eater_diet: User["diet"]; eater_allergens: string[]; eater_avoid: string[]; eater_said: User["diet"] | null };

async function cartLines(userId: number) {
  // "offset 0" makes Postgres look up each dish and person by id. Left to choose, it read all 3,000 dishes, or every user, for one cart
  return q<Line>(`select d.*, c.quantity, c.accepted, c.eater_id, e.name as eater_name, e.diet as eater_diet, e.allergens as eater_allergens,
      coalesce((select state->'avoid' from chats where user_id = e.id), '[]'::jsonb) as eater_avoid,
      (select state->>'diet' from chats where user_id = e.id) as eater_said
    from cart_lines c cross join lateral (select * from dishes where id = c.dish_id offset 0) d
    cross join lateral (select * from users where id = c.eater_id offset 0) e
    where c.owner_id=$1 order by c.eater_id <> c.owner_id, c.eater_id, d.id`, [userId]);
}

/** The dish without the allergens its eater ticked off for it. Everything else about it still counts. */
const released = <T extends Pick<Dish, "allergens">>(dish: T, accepted: string[] = []): T => ({ ...dish, allergens: dish.allergens && dish.allergens.filter((a) => !accepted.includes(a)) });

/** The dataset has no fees, so these are 0 unless the deployment sets them. The total always includes them. */
export const charges = (subtotal: number) => ({
  delivery_fee: Number(process.env.DELIVERY_FEE || 0),
  packaging_fee: Number(process.env.PACKAGING_FEE || 0),
  taxes: Math.round((subtotal * Number(process.env.TAX_PERCENT || 0)) / 100),
});

const restaurantOf = async (lines: Line[]): Promise<Restaurant | undefined> =>
  lines.length ? (await q<Restaurant>(`select ${R} from restaurants where id=$1`, [lines[0].restaurant_id]))[0] : undefined;

export async function viewCart(user: User) {
  const lines = await cartLines(user.id);
  return priced(user, lines, await restaurantOf(lines));
}

function priced(user: User, lines: Line[], r: Restaurant | undefined) {
  const subtotal = lines.reduce((sum, l) => sum + l.price * l.quantity, 0);
  const fees = lines.length ? charges(subtotal) : { delivery_fee: 0, packaging_fee: 0, taxes: 0 };
  const total = subtotal + fees.delivery_fee + fees.packaging_fee + fees.taxes;
  return {
    restaurant: r ? restaurantView(r) : null,
    items: lines.map((l) => ({
      dish_id: l.id, name: l.name, quantity: l.quantity, price: l.price, line_total: l.price * l.quantity,
      spice_level: l.spice_level, veg_type: l.veg_type, allergens: l.allergens ?? [], ...(l.accepted.length && { accepted_allergens: l.accepted }),
      ...(l.eater_id !== user.id && { for: l.eater_name, eater: l.eater_id }),
    })),
    subtotal, ...fees, total,
    eta_minutes: r ? Math.max(...lines.map((l) => l.prep_minutes)) + travelMinutes(user, r) : null,
    over_budget: user.budget !== null && total > user.budget,
    above_2000: total > HIGH_VALUE,
  };
}

export type CartChange = { dish_id: string; quantity?: number; mode?: "add" | "set"; replace_cart?: boolean };

/** Puts a dish for `user` on `owner`'s cart. They differ only in a group order; the dish must suit the one eating it. */
export async function addToCart(user: User, { dish_id, quantity = 1, mode = "add", replace_cart }: CartChange, extra: string[] = [], owner = user, accept?: string[]) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) throw new AppError("Quantity must be a whole number from 0 to 50");
  const [dish] = await q<Dish>("select * from dishes where id=$1", [dish_id]);
  if (!dish) throw new AppError(`No dish ${dish_id}. ${USE_IDS}`, 404, "NOT_FOUND");
  const current = await cartLines(owner.id);
  const line = current.find((l) => l.id === dish_id && l.eater_id === user.id);
  const have = line?.quantity ?? 0;
  const accepted = [...new Set([...(line?.accepted ?? []), ...(accept ?? [])])];
  const next = mode === "set" ? quantity : have + quantity;
  if (next === 0) {
    await q("delete from cart_lines where owner_id=$1 and eater_id=$2 and dish_id=$3", [owner.id, user.id, dish_id]);
    return viewCart(owner);
  }
  if (quantity === 0) return viewCart(owner);
  if (next > 50) throw new AppError("At most 50 of one dish");
  const reason = blockReason(released(dish, accepted), user, extra);
  if (reason) throw new AppError(`Not added: ${dish.name} ${reason}`, 409, "UNSAFE_DISH");
  const [r] = await q<Restaurant>(`select ${R} from restaurants where id=$1`, [dish.restaurant_id]);
  if (!r.is_open) throw new AppError(`${r.name} is closed and cannot take orders`, 409, "RESTAURANT_CLOSED");
  if (r.city !== user.city) throw new AppError(`${r.name} is in ${r.city} and does not deliver to ${user.city}`, 409, "OUT_OF_AREA");
  if (owner !== user && !current.length) throw new AppError("The host has not picked a restaurant yet", 409, "EMPTY_CART");
  if (current.some((l) => l.restaurant_id !== dish.restaurant_id)) {
    if (owner !== user) throw new AppError("This group is ordering from another restaurant", 409, "OTHER_RESTAURANT");
    if (!replace_cart) throw new AppError("Your cart has items from another restaurant. Ask the user, then retry with replace_cart=true", 409, "OTHER_RESTAURANT");
    await clearCart(user);
  }
  // "add" increments in the database, so two adds at once both count. A dish that needs its earlier tick is only
  // changed, never put back: removed a moment ago, the tick went with it
  if (blockReason(released(dish, accept ?? []), user, extra)) await q(`update cart_lines set quantity = ${mode === "add" ? "least(50, quantity + $4)" : "$4"} where owner_id=$1 and eater_id=$2 and dish_id=$3`, [owner.id, user.id, dish_id, quantity]);
  else await q(`insert into cart_lines(owner_id, eater_id, dish_id, quantity, accepted) values($1,$2,$3,$4,$5) on conflict (owner_id, eater_id, dish_id) do update set
      accepted = (select coalesce(jsonb_agg(distinct a), '[]') from jsonb_array_elements(cart_lines.accepted || excluded.accepted) a), quantity =
    ${accept ? "cart_lines.quantity" : mode === "add" ? "least(50, cart_lines.quantity + excluded.quantity)" : "excluded.quantity"}`, [owner.id, user.id, dish_id, quantity, JSON.stringify(accept ?? [])]);
  return viewCart(owner);
}

export async function clearCart(user: User) {
  await q("delete from cart_lines where owner_id=$1", [user.id]);
  return viewCart(user);
}

/**
 * Puts one dish on the user's own cart although it has their allergens. Only the tick in the app's warning calls this: it is
 * no MCP tool and Genie cannot reach it. It counts for this cart line alone and ends with it; the allergy itself stays on.
 */
export async function releaseAllergens(user: User, dish_id: string, allergens: string[], replace_cart: boolean | undefined, extra: string[]) {
  const [dish] = await q<Dish>("select * from dishes where id=$1", [dish_id]);
  const accept = allergens.filter((a) => dish?.allergens?.includes(a) && [...user.allergens, ...extra].includes(a));
  // a dish that is already there gets the tick, not a second portion
  return addToCart(user, { dish_id, replace_cart, mode: "set", quantity: 1 }, extra, user, accept);
}

/** Said again, an allergy counts again: it takes back what was ticked off before. Returns the dishes that now need a new tick. */
export const withdrawReleases = async (userId: number, allergens: string[]): Promise<string[]> => allergens.length === 0 ? [] :
  (await q(`update cart_lines c set accepted = c.accepted - $2::text[] from dishes d
    where d.id = c.dish_id and c.eater_id=$1 and c.accepted ?| $2::text[] returning d.name`, [userId, allergens])).map((r) => r.name);

/** The cart as it would be ordered right now, after re-running every safety rule. */
async function checkedCart(user: User, extra: string[]) {
  const lines = await cartLines(user.id);
  if (!lines.length) throw new AppError("Your cart is empty", 409, "EMPTY_CART");
  for (const line of lines) {
    const own = line.eater_id === user.id;
    const reason = own ? blockReason(released(line, line.accepted), user, extra) : blockReason(released(line, line.accepted), { diet: stricter(line.eater_diet, line.eater_said), allergens: line.eater_allergens }, line.eater_avoid);
    if (reason) {
      // the host must not learn a friend's allergy or diet from a refusal
      throw new AppError(own ? `Cannot order: ${line.name} ${reason}. Remove it first`
        : `Cannot order: ${line.name} no longer fits ${line.eater_name}'s own rules. Ask them to change it`, 409, "UNSAFE_DISH");
    }
  }
  // the same lines that were just checked: a second read could differ, or be empty after a double press
  const r = (await restaurantOf(lines))!;
  const cart = priced(user, lines, r);
  if (!r.is_open) throw new AppError(`${r.name} is closed and cannot take orders`, 409, "RESTAURANT_CLOSED");
  if (r.city !== user.city) throw new AppError(`${r.name} is in ${r.city} and does not deliver to ${user.city}`, 409, "OUT_OF_AREA");
  if (lines.some((l) => l.restaurant_id !== lines[0].restaurant_id)) throw new AppError("One restaurant per order");
  const hash = createHash("sha256")
    .update(JSON.stringify([user.address, cart.items.map((i) => [i.dish_id, i.quantity, i.price, i.eater, i.accepted_allergens]), cart.total, cart.eta_minutes]))
    .digest("hex");
  return { cart, hash, lines };
}

export type Limits = { max_total?: number; max_eta_minutes?: number };

/** Prices the cart and opens an approval: AWAITING_APPROVAL until it is placed, replaced, changed or expires. */
export async function previewOrder(user: User, limits: Limits = {}, extra: string[] = []) {
  // a preview that is refused below must not leave the yes to an older one usable
  await q("delete from confirmations where user_id=$1 and used_at is null", [user.id]);
  const { cart, hash, lines } = await checkedCart(user, extra);
  if (limits.max_total && cart.total > limits.max_total) {
    throw new AppError(`Total ₹${cart.total} is above the ₹${limits.max_total} limit. Change the cart, or ask the user for a new limit`, 409, "OVER_BUDGET");
  }
  if (limits.max_eta_minutes && cart.eta_minutes! > limits.max_eta_minutes) {
    throw new AppError(`Delivery takes about ${cart.eta_minutes} minutes, longer than the ${limits.max_eta_minutes} asked for`, 409, "TOO_SLOW");
  }
  // short, because models miscopy long ids; it only works for this user, once, for 5 minutes
  const id = newConfirmation();
  await q(`insert into confirmations(id, user_id, session, cart_hash, total, expires_at)
    values($1,$2,$3,$4,$5, now() + make_interval(mins => $6))
    on conflict (user_id) where used_at is null
    do update set id = excluded.id, session = excluded.session, cart_hash = excluded.cart_hash, total = excluded.total,
      expires_at = excluded.expires_at, second_id = null`,
    [id, user.id, user.session, hash, cart.total, CONFIRM_MINUTES]);
  const others = lines.filter((l) => l.eater_id !== user.id);
  const yours = others.length ? " in your dishes" : "";
  const mine = lines.filter((l) => l.eater_id === user.id && l.accepted.length);
  const checks = [...new Set([...user.allergens, ...extra])].filter((a) => !mine.some((l) => l.accepted.includes(a))).map((a) => `No ${a.replace("_", " ")} declared${yours}`);
  if (others.length) checks.push("Each friend's dishes match their own diet and allergies");
  else if (user.diet !== "nonveg") checks.push({ veg: "Vegetarian", jain: "Jain friendly", eggetarian: "No meat or fish" }[user.diet]);
  checks.push("Restaurant is open", "Prices checked");
  const warnings = mine.map((l) => `${l.name} contains ${l.accepted.join(", ").replaceAll("_", " ")}. You are allergic to it or asked to avoid it, and chose to have it anyway.`);
  // food that is right for one person can still be a danger to another at the same table
  for (const l of lines) {
    const risk = lines.some((o) => o.eater_id !== l.eater_id && l.allergens?.some((a) => [...o.eater_allergens, ...o.eater_avoid].includes(a)));
    if (risk) warnings.push(`Someone in this group is allergic to something in ${l.name}. Keep it apart from their food.`);
  }
  if (cart.over_budget) warnings.push(`Total ₹${cart.total} is over your usual budget of ₹${user.budget}.`);
  if (cart.above_2000) warnings.push(`Total ₹${cart.total} is above ₹${HIGH_VALUE}, so it needs two separate approvals.`);
  return {
    confirmation_id: id, expires_in_seconds: CONFIRM_MINUTES * 60, address: user.address, ...cart,
    approvals_needed: cart.above_2000 ? 2 : 1, checks, warnings,
  };
}

const newConfirmation = () => `cnf_${randomBytes(6).toString("hex")}`;
const LIVE = "id=$1 and user_id=$2 and session=$3 and used_at is null and expires_at > now()";

/**
 * Records the first of the two approvals an order above ₹2,000 needs, and returns the id that gives the second.
 * That id exists only in the answer to the first, so a burst of identical requests can never be both.
 */
export async function recordFirstApproval(user: User, confirmationId: string): Promise<string | undefined> {
  const [row] = await q(`update confirmations set second_id = coalesce(second_id, $4) where ${LIVE} returning second_id`,
    [confirmationId, user.id, user.session, newConfirmation()]);
  return row?.second_id;
}

const orderFrom = async (user: User, confirmationId: string): Promise<string | undefined> =>
  (await q("select o.id from confirmations c join orders o on o.confirmation_id = c.id where (c.id=$1 or c.second_id=$1) and c.user_id=$2", [confirmationId, user.id]))[0]?.id;

export async function placeOrder(user: User, confirmationId: string, secondApproval = false, extra: string[] = []) {
  try {
    return await placeOnce(user, confirmationId, secondApproval, extra);
  } catch (error) {
    // the reply to the first call may have been lost, so a retry must learn that its order exists
    const id = await orderFrom(user, confirmationId);
    throw id ? new AppError(`Already placed: this approval became order ${id}. Use track_order, and do not order again`, 409, "ALREADY_PLACED") : error;
  }
}

async function placeOnce(user: User, confirmationId: string, secondApproval: boolean, extra: string[]) {
  const { cart, hash } = await checkedCart(user, extra);
  const invalid = () => new AppError(
    "Confirmation id is invalid, expired, already used, or the cart changed. Call preview_order again and re-confirm with the user", 409, "BAD_CONFIRMATION");
  const [live] = await q(`select id from confirmations where ${LIVE.replace("id=$1", "(id=$1 or second_id=$1)")} and cart_hash=$4`,
    [confirmationId, user.id, user.session, hash]);
  if (!live) throw invalid();
  // the first id can never place a large order, whatever flags the client sends
  if (cart.total > HIGH_VALUE && (live.id === confirmationId || !secondApproval)) {
    const second = await recordFirstApproval(user, live.id);
    if (!second) throw invalid();
    throw new AppError(`Total ₹${cart.total} is above ₹${HIGH_VALUE}. Ask the user a second time. If they agree, call again with confirmation_id=${second} and confirm_high_value=true`, 409, "SECOND_APPROVAL_REQUIRED");
  }
  const id = `ord_${randomUUID().slice(0, 8)}${Date.now().toString(36)}`;
  const items = cart.items.map(({ dish_id, name, quantity, price, ...i }) => ({ dish_id, name, quantity, price, ...(i.eater && { for: i.for, eater: i.eater }) }));
  // one statement, so it is all or nothing: the id is spent, the order exists and the cart is empty, exactly once
  const placed = await q(`with used as (
      update confirmations set used_at = now() where ${LIVE} and cart_hash=$4
        and (select sum(quantity) from cart_lines where owner_id=$2) = $11 -- a friend may have added a dish a moment ago
      returning id
    ), emptied as (delete from cart_lines where owner_id=$2 and exists (select 1 from used)),
    closed as (update groups set order_id=$5 where host_id=$2 and order_id is null and exists (select 1 from used))
    insert into orders(id, user_id, restaurant_id, items, total, address, eta_minutes, confirmation_id)
    select $5::text, $2::int, $6::text, $7::jsonb, $8::int, $9::text, $10::int, id from used returning id`,
    [live.id, user.id, user.session, hash, id, cart.restaurant!.restaurant_id, JSON.stringify(items), cart.total, user.address, cart.eta_minutes,
      cart.items.reduce((n, i) => n + i.quantity, 0)]);
  if (!placed.length) throw invalid();
  return trackOrder(user, id);
}

/** The Approve button: a signed-in person acting on the order they are looking at, with no model in between. */
export async function approveOrder(user: User, confirmationId: string, step: number, extra: string[] = []) {
  try {
    return { status: "ORDER_PLACED", order: await placeOrder(user, confirmationId, step === 2, extra) };
  } catch (error) {
    if (step === 1 && error instanceof AppError && error.code === "SECOND_APPROVAL_REQUIRED") {
      return { status: "AWAITING_SECOND_APPROVAL", confirmation_id: await recordFirstApproval(user, confirmationId) };
    }
    if (error instanceof AppError && error.code === "ALREADY_PLACED") return { status: "ORDER_PLACED", order: await trackOrder(user, (await orderFrom(user, confirmationId))!) };
    throw error;
  }
}

const STAGES = [["PLACED", 0], ["ACCEPTED", 1], ["PREPARING", 2], ["OUT_FOR_DELIVERY", 4], ["DELIVERED", 6]] as const;

/** The simulator: status is a function of time since the order was placed, so no worker process is needed. */
export function statusAt(secondsSincePlaced: number, step = Number(process.env.SIM_STAGE_SECONDS || 30)) {
  return STAGES.findLast(([, at]) => Math.max(0, secondsSincePlaced) >= at * step)![0];
}

/** Milliseconds until an order's status changes by itself, so nobody has to keep asking. Infinity once it is over. */
export function untilNextStage(order: { status: string; placed_at: string }, now = Date.now(), step = Number(process.env.SIM_STAGE_SECONDS || 30)) {
  if (order.status === "CANCELLED") return Infinity;
  const next = STAGES.find(([, at]) => new Date(order.placed_at).getTime() + at * step * 1000 > now);
  return next ? new Date(order.placed_at).getTime() + next[1] * step * 1000 - now : Infinity;
}

const orderView = (o: any) => ({
  order_id: o.id as string,
  status: o.cancelled_at ? "CANCELLED" : statusAt((Date.now() - new Date(o.placed_at).getTime()) / 1000),
  restaurant: o.restaurant as string,
  items: o.items as { dish_id: string; name: string; quantity: number; price: number; for?: string; eater?: number }[],
  total: o.total as number,
  address: o.address as string,
  eta_minutes: o.eta_minutes as number,
  placed_at: new Date(o.placed_at).toISOString(),
});

const ORDERS = "select o.*, r.name as restaurant from orders o join restaurants r on r.id = o.restaurant_id where o.user_id=$1";

export async function listOrders(user: User, limit = 10) {
  return (await q(`${ORDERS} order by o.placed_at desc limit $2`, [user.id, limit])).map(orderView);
}

export async function trackOrder(user: User, orderId: string) {
  const [order] = await q(`${ORDERS} and o.id=$2`, [user.id, orderId]);
  if (!order) throw new AppError("No such order", 404, "NOT_FOUND");
  return orderView(order);
}

export async function cancelOrder(user: User, orderId: string) {
  const order = await trackOrder(user, orderId);
  if (order.status !== "PLACED" && order.status !== "ACCEPTED") {
    throw new AppError(`Order is ${order.status} and can no longer be cancelled`, 409, "TOO_LATE");
  }
  await q("update orders set cancelled_at=now() where id=$1 and user_id=$2", [orderId, user.id]);
  return trackOrder(user, orderId);
}

/** Puts a past order back in the cart as it can be ordered today, and says what is different. Friends' dishes are left out. */
export async function repeatOrder(user: User, orderId: string, replace_cart = false, extra: string[] = []) {
  const items = (await trackOrder(user, orderId)).items.filter((i) => !i.for);
  if ((await cartLines(user.id)).length) {
    if (!replace_cart) throw new AppError("Your cart is not empty. Ask the user, then retry with replace_cart=true", 409, "OTHER_RESTAURANT");
    await clearCart(user);
  }
  const changes: { name: string; change: string; instead: Awaited<ReturnType<typeof dishDetails>>["alternatives"] }[] = [];
  for (const item of items) {
    const { dish, blocked_reasons, alternatives } = await dishDetails(user, item.dish_id, extra);
    if (blocked_reasons.length) changes.push({ name: item.name, change: `Left out: ${blocked_reasons.join(", ")}`, instead: alternatives });
    else {
      await addToCart(user, { dish_id: item.dish_id, quantity: item.quantity, mode: "set" }, extra);
      if (dish.price !== item.price) changes.push({ name: item.name, change: `Price was ₹${item.price}, now ₹${dish.price}`, instead: [] });
    }
  }
  return { ...(await viewCart(user)), changes };
}
