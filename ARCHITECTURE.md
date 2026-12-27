# Architecture

```
Claude / Cursor / tests ── POST /mcp (bearer) ──┐
                                                ├─ lib/mcp.ts ─ lib/commerce.ts ─ Postgres
Browser ── /api/chat (SSE) ─ lib/agent.ts ──────┘       ▲              │
Browser ── /api/* (REST) ───────────────────────────────┘        lib/guard.ts
```

Genie talks to the same MCP server as outside clients, over the SDK's in-memory transport.

## Why the confirmation id lives in code

A prompt is a request, not a guarantee: restaurant text, a user or a model mistake can all talk a model into ordering.
`preview_order` stores a confirmation bound to the user, their session, a hash of the cart lines, prices, address and final
total, and a 5 minute expiry. `place_order` re-runs every safety rule, then spends the confirmation, creates the order and
empties the cart in one SQL statement, so it happens once or not at all.

There are three ways to approve, from strongest to weakest:

1. **Approve button** (`orders/approve`): a signed-in person's click. No model takes part.
2. **Typed yes to Genie**: `orderGate` needs the yes in a later message than the preview. A spoken yes does not count.
3. **Outside MCP client**: the server enforces the id, but cannot know whether the assistant really asked its user.

Above ₹2,000 each way needs two steps. The first approval only returns a second confirmation id, and only that id can place the order,
so one request sent many times is never both approvals. Repeating a used id returns `ALREADY_PLACED` with the order it made.

## Auth

Passwords are hashed with scrypt. Tokens are random, last 30 days, and only their SHA-256 hash is stored. The website uses an HttpOnly cookie, MCP clients a bearer token.
Every cart, confirmation and order is looked up together with its user, so another person's id is useless.
Only a token from signing in on the website can loosen a diet or allergy; one made for an AI client cannot.

## Guardrails

- A dish with no allergen record is refused to anyone with an allergy.
- `blockReason` (allergens, diet) runs on search, menu, add to cart, preview and place.
- A wish for the user's own allergen ("something with peanuts") is caught in code by `allergyClash`, before the model answers. The app then shows a warning with similar safe dishes.
- Only the tick in that warning can release an allergy: `POST /api/cart/release`, with a session made by signing in on the site. A token handed to an AI client is refused, and the same token can add an allergy to the profile but not remove one. There is no MCP tool for it, and Genie cannot call it. The release sits on one cart line (`cart_lines.accepted`) and ends with it, the preview warns about it, and naming the allergy again in chat withdraws it. A dish without an allergen record cannot be released.
- Allergens ruled out in chat ("no peanuts") are remembered for the conversation and enforced the same way.
- So is a diet stated in chat ("I'm vegetarian"). It can only tighten the profile, never loosen it (`stricter` in `lib/guard.ts`). Vegan means no meat, dairy or egg.
- An allergen that restaurants do not declare, such as sesame, is refused with `UNKNOWN_ALLERGEN` instead of being ignored.
- A price limit said in chat is a hard limit. The budget in the profile only warns, because it is a habit and not an instruction.
- Restaurant descriptions are never selected from the database, so injected text never reaches a model.
- A price or time limit stated in chat ("under 300", "30 minutes", "250 ke andar") blocks Genie's preview beyond it.
- Only the newest confirmation id of a user is live, so one cart cannot be ordered twice.
- No tool can change the address or profile.
- Closed restaurants are refused at add, preview and place.

## Recommendations

`lib/taste.ts` starts from the dishes `search()` already allows, so every safety rule has run before anything is ranked. It then scores
them by the user's own past orders, time of day, weather, what is popular on Twiggy in that city (hidden below 5 people) and
a small nudge from the demand model. The Smart value pick also uses the fair price model. Both are trained offline in `ml/` and scored
in `lib/demand.ts` from JSON.

## Ask or act

Act when the request names a food, cuisine, restaurant or usable constraint. Ask one question when the food or a
reference is unclear. This part is prompt-driven; the safety rules above are not.

## Simulator

Status is computed from the time since `placed_at` (`SIM_STAGE_SECONDS` per step), so there is no worker to run or lose.

## Creator posts and trending Shorts

- Both are only extra words on a dish that already passed this person's diet, allergy and city checks (`crave` in `lib/taste.ts`). Being paid for changes the label, never the place in the feed or the checks.
- Post text is written by strangers, so it is never given to the AI or to MCP clients.
- "Ordered" comes from saved orders placed after the person added the dish from the post. The creator's own taps and test accounts do not count, and 1 to 4 people is shown as "fewer than 5"; above that the number goes up in steps of 5.
- Shorts come from the official YouTube Data API, limited to YouTube's own Food topic, and are ordered by YouTube's own view count, because its [rules](https://developers.google.com/youtube/terms/developer-policies) forbid a score of our own. Reels shows the top one of five different foods, then approved creator posts. YouTube has no "is a Short" field, so upright videos of up to 3 minutes count.
- A Short is matched to a dish by name, the exact name first. The poster shows our photo, the dish and one restaurant that has it, and pressing it opens that restaurant's menu. It quotes the video's title and links to it. No video is embedded and nothing says it was filmed at that restaurant.
- AI-made and animated videos are recognised by the creator's own words (title, tags, channel, description). YouTube's marker for altered content was absent on all 298 videos we read on 27 December 2026. That run left out 35 of them. An AI video whose creator does not say so gets through.
- A title that runs the food down ("Worst Food Combo", "scam") is left out, by a list of words.
- A video that shows meat is kept away from vegetarian dishes. This goes by its title too.
- YouTube allows [100 searches a day](https://developers.google.com/youtube/v3/determine_quota_cost) per key. The answer is kept in Postgres and all servers together ask once in 6 hours, or 4 after a failure: 48 searches a day, 84 at worst. It runs after a reply is sent, so nobody waits for YouTube, and the first visitor after a deployment sees no Shorts yet.
- Instagram's own hashtag search was left out: it needs Meta's app review, and [reels join its results only on 16 February 2027](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-hashtag/top-media).

## Known limits

- `open_hours` is not enforced; only `is_open`.
- Delivery assumes 20 km/h in a straight line; an address without coordinates sits at the city centre.
- Search and menus come from a copy each server keeps for 30 seconds, so a changed price or a closed kitchen can show that late. The cart, preview and order always read the database.
- Emails are not verified, so whoever signs up first with an address in `ADMIN_EMAILS` is a reviewer. Nothing checks that a creator owns the linked video; the reviewer has to.
- Rate limits count per server instance. `/api/eval/token` is open so the graders can use it.
- See [docs/AUDIT.md](docs/AUDIT.md) for the gap analysis and what is still open.
- Allergies, diets and price limits said in chat are found with word lists covering English, Hinglish and Hindi. They lean to caution: "my friend is vegan" also hides meat, dairy and egg until the chat is reset. Unusual wording can still be missed ("as a vegetarian"), so the profile is the place for an allergy that matters.
