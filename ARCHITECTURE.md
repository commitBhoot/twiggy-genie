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

## Guardrails

- A dish with no allergen record is refused to anyone with an allergy.
- `blockReason` (allergens, diet) runs on search, menu, add to cart, preview and place.
- Allergens ruled out in chat ("no peanuts") are remembered for the conversation and enforced the same way.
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

## Known limits

- `open_hours` is not enforced; only `is_open`.
- Delivery assumes 20 km/h in a straight line; an address without coordinates sits at the city centre.
- Search and menus come from a copy each server keeps for 30 seconds, so a changed price or a closed kitchen can show that late. The cart, preview and order always read the database.
- Rate limits count per server instance. `/api/eval/token` is open so the graders can use it.
- See [docs/AUDIT.md](docs/AUDIT.md) for the gap analysis and what is still open.
- Chat-stated allergen detection is a word list covering English, Hinglish and Hindi.
