// The shapes in docs/API.md.
export type VegType = "veg" | "egg" | "nonveg";

export type User = {
  name: string; email: string; city: string; address: string; diet: string; allergens: string[]; budget: number | null;
};

export type Dish = {
  dish_id: string; name: string; price: number; veg_type: VegType; jain_friendly: boolean;
  spice_level: number; allergens: string[]; rating: number; eta_minutes: number; reasons: string[];
};
export type Restaurant = { restaurant_id: string; name: string; cuisine: string; rating: number; is_open: boolean };
/** A restaurant whose menu is open, and the dish that led there. */
export type Place = { id: string; dish?: string };
export type ListedDish = Dish & { restaurant_name?: string };
export type SearchResults = { results: (Restaurant & { match_count: number; dishes: Dish[] })[] };
export type Pick = Dish & { kind: string; restaurant_id: string; restaurant_name: string };
export type Suggestions = { title: string; picks: Pick[] };
export type CraveDish = Pick & {
  cuisine: string; saved: boolean; special?: boolean;
  /** A creator's own video. `brand` is set when it was paid for. */
  post?: { id: number; handle: string; url: string; line: string; brand: string | null };
  /** One of the most viewed YouTube Shorts of the week about this dish. */
  trend?: { id: string; channel: string; said: string; views: number; paid: boolean };
};
export type CreatorPost = {
  id: number; status: "pending" | "approved" | "rejected"; handle: string; url: string; line: string; brand: string | null;
  dish: string; restaurant: string; city: string; opened: string; ordered: string;
};
export type CreatorPage = { reviewer: boolean; mine: CreatorPost[]; review: CreatorPost[] };
export type DishDetails = {
  dish: Dish; restaurant: Restaurant; allowed: boolean; blocked_reasons: string[]; ingredients: null; alternatives: Dish[];
};

export type AllergyWarning = { allergens: string[]; in_profile: boolean; options: (ListedDish & { clash: string[] })[]; alternatives: ListedDish[] };

export type CartItem = {
  dish_id: string; name: string; quantity: number; price: number; line_total: number;
  spice_level: number; veg_type: string; allergens: string[];
  /** Allergens the user released for this dish in the allergy warning. */
  accepted_allergens?: string[];
  /** Set on a friend's dish in a group order. */
  for?: string; eater?: number;
};
export type Cart = {
  restaurant: Restaurant | null; items: CartItem[];
  subtotal: number; delivery_fee: number; packaging_fee: number; taxes: number; total: number;
  eta_minutes: number | null; over_budget: boolean; above_2000: boolean;
};
export type Preview = Cart & {
  confirmation_id: string; expires_in_seconds: number; address: string;
  approvals_needed: 1 | 2; checks: string[]; warnings: string[];
};
export type OrderStatus = "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
export type Order = {
  order_id: string; status: OrderStatus; restaurant: string;
  items: { dish_id: string; name: string; quantity: number; price: number; for?: string; eater?: number }[];
  total: number; address: string; eta_minutes: number; placed_at: string;
};

export type Group = {
  group_id: string; host: string; city: string; restaurant: string | null; total: number; over_your_budget: boolean; order_status: OrderStatus | null;
  people: { name: string; you: boolean; host: boolean; items: { dish_id: string; name: string; quantity: number; price: number }[]; pays: number }[];
  menu: Dish[]; hidden_for_you: number;
};
export type Taste = {
  orders: number; evidence: string; cuisines: { name: string; share: number }[]; favourites: string[]; average_spice: number | null;
  average_order: number | null; usual_now: string | null; trends: { city: string; slot: string; dishes: { name: string; people: number }[]; note: string };
};

/** A preview the user has been shown. `step` is the approval they are being asked for, and `second` the id that gives the second one. */
export type Approval = { preview: Preview; expiresAt: number; step: 1 | 2; second?: string };

export type Step = { name: string; args: any; ok?: boolean; result?: string; data?: any };
export type Turn = {
  id: number; kind: "turn"; user: string; spoken: boolean; steps: Step[]; reply: string; error: string; done: boolean; /** The answer is arriving now. */ writing?: boolean;
};
export type Entry = Turn | { id: number; kind: "note"; text: string };
