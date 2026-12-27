import type { Cart, Entry, ListedDish, Order, SearchResults, Step, Turn } from "./types.ts";

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
export const words = (key: string) => key.replaceAll("_", " ").toLowerCase();
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
export const plain = (reply: string) => reply.replace(/[*_#`]/g, "").trim();
/** "dairy, egg and gluten" */
export const listed = (allergens: string[]) => allergens.map(words).join(", ").replace(/, ([^,]*)$/, " and $1");

export const allergenLine = (allergens: string[]) =>
  allergens.length ? `Declared: ${allergens.map(words).join(", ")}` : "No allergens declared";

export const DIET_NAMES: Record<string, string> = {
  veg: "Vegetarian", jain: "Jain", eggetarian: "Eggetarian", nonveg: "Non-vegetarian",
};
export const STATUS_NAMES: Record<Order["status"], string> = {
  PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Being prepared", OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered", CANCELLED: "Cancelled",
};
/** The same list as CRAVINGS in lib/taste.ts, which cannot be imported here because it reads the database. */
export const CRAVINGS = ["Spicy", "Cheesy", "Crunchy", "Comfort food", "Sweet", "Light", "Filling", "Street food", "Something new"];

export const isActive = (order: Order) => order.status !== "DELIVERED" && order.status !== "CANCELLED";

const lines = (cart: Cart) => JSON.stringify([cart.total, cart.items.map((i) => [i.dish_id, i.quantity, i.price, i.accepted_allergens]).sort()]);
/** Same dishes, quantities, ticked allergens and total, so a preview of one still describes the other. */
export const sameCart = (a: Cart, b: Cart) => lines(a) === lines(b);

/** Newest first, with incoming orders replacing the ones already known. */
export function mergeOrders(known: Order[], incoming: Order[]) {
  const byId = new Map([...known, ...incoming].map((o) => [o.order_id, o]));
  return [...byId.values()].sort((a, b) => b.placed_at.localeCompare(a.placed_at));
}

function searchWords(args: any) {
  return [
    args.veg_only && "veg",
    [args.query, args.cuisine].filter(Boolean).join(", ") || "dishes",
    args.max_price && `under ${rupees(args.max_price)}`,
    args.max_eta_minutes && `within ${args.max_eta_minutes} min`,
    args.min_spice && `spice ${args.min_spice} or more`,
    args.max_spice !== undefined && `spice up to ${args.max_spice}`,
    args.exclude_allergens?.length && `without ${args.exclude_allergens.map(words).join(", ")}`,
  ].filter(Boolean).join(" ");
}

// tool name -> [while running, when finished, what]
function phrase({ name, args, data }: Step): [string, string, string] {
  const dish = data?.items?.find((i: any) => i.dish_id === args.dish_id)?.name ?? "a dish";
  switch (name) {
    case "search_restaurants":
    case "search_menu": return ["Searching", "Searched", searchWords(args)];
    case "get_menu": return ["Reading", "Read", "the restaurant's menu"];
    case "get_dish_details": return ["Looking up", "Looked up", data?.dish?.name ?? "a dish"];
    case "get_user_profile": return ["Checking", "Checked", "your diet and allergies"];
    case "view_cart": return ["Checking", "Checked", "your cart"];
    case "remove_from_cart": return ["Removing", "Removed", "a dish from your cart"];
    case "add_to_cart":
    case "update_cart_item":
      if (args.quantity === 0) return ["Removing", "Removed", "a dish from your cart"];
      if (args.mode === "set" || name === "update_cart_item") return ["Setting", "Set", `${dish} to ${args.quantity ?? 1}`];
      return ["Adding", "Added", `${args.quantity ?? 1} × ${dish}`];
    case "get_recommendations": return ["Choosing", "Chose", `dishes ${args.craving ? `for a ${words(args.craving)} craving` : "for you"}`];
    case "get_taste_profile": return ["Checking", "Checked", "what you usually order"];
    case "repeat_order": return ["Bringing back", "Brought back", "a past order"];
    case "preview_order": return ["Pricing", "Priced", "your order and ran the safety checks"];
    case "place_order": return ["Placing", "Placed", "your approved order"];
    case "track_order": return ["Checking", "Checked", "your order status"];
    case "cancel_order": return ["Cancelling", "Cancelled", "your order"];
    default: return ["Using", "Used", words(name)];
  }
}

/** One line of the activity timeline, in plain words. `finished` is whether the whole turn is over. */
export function describeStep(step: Step, finished: boolean) {
  const [doing, done, what] = phrase(step);
  if (step.ok === undefined) return finished ? `${doing} ${what} did not finish` : `${doing} ${what}`;
  if (step.ok) {
    const found = (step.data?.results as SearchResults["results"] | undefined)?.reduce((n, r) => n + r.match_count, 0);
    return `${done} ${what}${found === undefined ? "" : found ? `, ${found} found` : ", nothing matched"}`;
  }
  // the order gate answers in words meant for the model, so say it in the user's terms
  if (step.name === "place_order") return "Order held back: it did not pass the approval check";
  const reason = step.result && !/^[[{]/.test(step.result) && step.result.length < 200 ? step.result : `${doing} ${what} was refused`;
  return `Stopped: ${reason}`;
}

/** Dishes found by a turn's searches, taking each restaurant's best match first so the first cards differ. */
export function foundDishes(steps: Step[]): ListedDish[] {
  const seen = new Set<string>();
  return steps.flatMap((s): ListedDish[] => {
    if (s.ok && s.name === "get_recommendations") return [...(s.data?.picks ?? []), ...(s.data?.specials ?? [])];
    const results: SearchResults["results"] = (s.ok && s.data?.results) || [];
    return results
      .flatMap((r) => r.dishes.map((d, rank) => ({ ...d, restaurant_name: r.name, rank })))
      .sort((a, b) => a.rank - b.rank);
  }).filter((d) => !seen.has(d.dish_id) && seen.add(d.dish_id));
}

/** Saved chat messages as turns: each user message starts one, and replies join the turn before them. */
export function turnsFrom(history: { role: string; content: string }[], nextId: () => number): Entry[] {
  const turns: Turn[] = [];
  for (const { role, content } of history) {
    if (role === "user" || !turns.length) {
      turns.push({ id: nextId(), kind: "turn", user: "", spoken: false, steps: [], reply: "", error: "", done: true });
    }
    const turn = turns.at(-1)!;
    if (role === "user") turn.user = content;
    else turn.reply = [turn.reply, content].filter(Boolean).join("\n\n");
  }
  return turns;
}

/** The address with its city, once. */
export const fullAddress = ({ address, city }: { address: string; city: string }) => (address.toLowerCase().includes(city.toLowerCase()) ? address : `${address}, ${city}`);
