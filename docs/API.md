# API contract for the web app

All under `/api`, JSON, session cookie or bearer token. Errors: `{ "error": string, "code": string }` with a 4xx/5xx status.
Rupee amounts are whole numbers.

```ts
type Dish = { dish_id: string; name: string; price: number; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean;
  spice_level: number /* 0-5 */; allergens: string[]; allergens_known: boolean /* false: no information, not "none" */; rating: number; eta_minutes: number; reasons: string[] /* why it matches */ };
type Restaurant = { restaurant_id: string; name: string; cuisine: string; rating: number; is_open: boolean };
type Cart = { restaurant: Restaurant | null;
  items: { dish_id: string; name: string; quantity: number; price: number; line_total: number; spice_level: number; veg_type: string; allergens: string[]; accepted_allergens?: string[] /* ticked by the user for this line */; for?: string; eater?: number /* a friend in a group order */ }[];
  subtotal: number; delivery_fee: number; packaging_fee: number; taxes: number; total: number; eta_minutes: number | null;
  over_budget: boolean; above_2000: boolean };
type Preview = Cart & { confirmation_id: string; expires_in_seconds: number; address: string;
  approvals_needed: 1 | 2; checks: string[] /* "No peanut declared", "Vegetarian" */; warnings: string[] };
type Order = { order_id: string; status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  restaurant: string; items: { dish_id: string; name: string; quantity: number; price: number; for?: string; eater?: number }[];
  total: number; address: string; eta_minutes: number; placed_at: string };
type DishDetails = { dish: Dish; restaurant: Restaurant; allowed: boolean; blocked_reasons: string[];
  ingredients: null /* not in the dataset: show "not provided by the restaurant" */; alternatives: Dish[] };
```

| Call | Returns |
|---|---|
| `POST auth/signup` `{email, password, profile}`, `POST auth/login` `{email, password}`, `POST auth/logout` | `{ok}` |
| `GET me` | `{name, email, city, address, diet, allergens, budget}` (401 when signed out) |
| `PUT me` profile | `{ok}` |
| `POST me/token` | `{token}` for MCP clients |
| `POST eval/token` `{diet, allergens, city, budget}` | `{token}` of a new test user, no sign-in needed |
| `GET recommendations?craving` | `{title, slot, weather, evidence, note, picks, specials}`; each pick is a `Dish & {kind, restaurant_id, restaurant_name, cuisine}` |
| `GET crave?craving&saved=true&reels=true`, with the filters of `GET restaurants` (`min_rating` is the dish's here) | `{dishes}`: up to 20 of the same picks with `saved`, one per dish name; skipped dishes stay away for 7 days |
| `GET crave`, extra fields | In the full feed the first dish has `special: true`. Others may carry `post` `{id, handle, url, line, brand}` (a creator's video; `brand` means paid) or `trend` `{about, id, channel, said, views, paid, meat}` (a YouTube Short). `reels=true` returns up to 5 trending and 5 creator posts |
| `POST crave/vote` `{dish_id, liked}` | `true` saves, `false` skips, `null` clears |
| `GET creator/posts` | `{reviewer, mine, review}`: your posts with how many people `opened` and `ordered` (in steps of 5), and for a reviewer what to decide on |
| `POST creator/posts` `{url, handle, dish_id, line, paid, brand}` | An Instagram reel or YouTube Short. Waits for a reviewer. `brand` is required when `paid` |
| `POST creator/posts/:id/review` `{approve}` | Reviewers only (`ADMIN_EMAILS`). `false` also takes down a live post, for good |
| `POST creator/posts/:id/seen` `{did}` | `open` or `add`, counted once per person |
| `DELETE creator/posts/:id` | Your own post |
| `GET taste`, `DELETE taste` | what past orders say and what is popular in the city; delete forgets it, saves and skips too |
| `POST orders/:id/repeat` `{replace_cart?}` | `Cart & {changes: {name, change, instead: Dish[]}[]}` |
| `GET group`, `POST group`, `DELETE group` | the host's open group order: read, open on the current cart, end |
| `GET groups/:id`, `POST groups/:id/join`, `POST groups/:id/dishes` `{dish_id, quantity}` | a friend's view: people, shares, a menu safe for them |
| `GET restaurants?query&cuisine&veg_only&min_rating&limit&max_price&max_eta_minutes&min_spice&max_spice` | `{city, note, results: (Restaurant & {match_count, dishes: Dish[]})[]}` |
| `GET restaurants/:id/menu` | The restaurant's dishes that fit the user, and how many were hidden |
| `GET dishes/:id` | `DishDetails` |
| `GET cart`, `DELETE cart` | `Cart` |
| `POST cart` `{dish_id, quantity, mode: "add" or "set", replace_cart?}` | `Cart`. Code `OTHER_RESTAURANT` (409) means ask, then resend with `replace_cart: true` |
| `POST cart/release` `{dish_id, allergens, replace_cart?}` | `Cart`. The user's own tick for one dish. Website sign-in only: a bearer token gets 403 `USER_ONLY` |
| `POST orders/preview` | `Preview`. Starts the approval, valid 5 minutes, void when the cart or address changes |
| `POST orders/approve` `{confirmation_id, step}` | The Approve button. `step` is 1, or 2 for the second approval above ₹2000. Returns `{status: "AWAITING_SECOND_APPROVAL", confirmation_id}`, whose new id the second approval must use, or `{status: "ORDER_PLACED", order: Order}` |
| `POST orders` `{confirmation_id, confirm_high_value?}` | The same gate as the `place_order` tool |
| `GET orders` | `Order[]`, newest first |
| `GET orders/:id` | `Order` |
| `POST orders/:id/cancel` | `Order`, only while PLACED or ACCEPTED |
| `GET orders/stream` | SSE, each message is `Order[]` (or `{type:"error"}`: ignore non-arrays) |
| `GET metrics` | `{[label: string]: number}` safety and usage counters |
| `GET chat` | `{role: "user" or "assistant", content: string}[]` |
| `DELETE chat` | `{ok}` |
| `POST chat` `{message, via?: "voice", edited?: boolean}` | SSE stream, see below |
| `POST voice` multipart `audio` | `{text}`. Code `VOICE_NOT_CONFIGURED` (503) when the server has no speech key |

## Chat stream events

`data: <json>\n\n`, each one of:

- `{type: "delta", text}` part of Genie's reply
- `{type: "tool", name, args}` a tool started
- `{type: "tool_result", name, ok, result: string, data: object | null}` it finished; `data` is the typed result
  (`search_restaurants`: the restaurants shape; `search_menu`: `{dishes, note}`; cart tools: `Cart`; `preview_order`: `Preview`; `place_order`: `Order`)
- `{type: "allergy", allergens, in_profile, options, alternatives}` the user asked for something they are allergic to; the app shows a warning
- `{type: "done", usage, ms}` or `{type: "error", message}`

A yes that arrives with `via: "voice"` never places an order. The user must press Approve or type it.
