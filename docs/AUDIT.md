# Audit and gap analysis

Audit of the first version against the product engineering spec, what changed, and what is still open.

## References

Ideas only, no code taken. Raymi Eats and AgentPay state MIT. The voice order and food agent repos showed no licence.

| Project | What Twiggy took from it | What Twiggy does differently |
|---|---|---|
| Raymi Eats | Short-lived single-use token, cart fingerprint, server totals | Its approval flag passes through the model. Twiggy has an Approve button that does not. Safety is recomputed when placing, not only at preview |
| Swiggy Voice Order | Voice, then tools, then spoken reply | It uses a retiring model, English only. Twiggy sends Hindi and English hints, always shows an editable transcript, and a spoken yes cannot order |
| Food Agent | Final payable as the budget, limits checked by code | Limits stated in chat are held in state and enforced at preview |
| AgentPay | Approval kept apart from execution, activity history | It can overspend when two payments run at once. Twiggy spends the approval, creates the order and empties the cart in one SQL statement |
| OpenAI transcription docs | `gpt-transcribe` for recordings | |

## Gaps found and closed

| Area | Before | Now |
|---|---|---|
| Approval | Yes in chat, relayed by the model | Also `orders/approve`, a signed-in person's click with no model involved |
| Token binding | User, cart, address | Also session and final total, including fees |
| Order creation | Three separate queries | One atomic statement, one order per confirmation id |
| Above ₹2,000 | One flag a client could send at once | The first call is always refused; two recorded steps |
| Unknown allergens | Would have crashed | Refused to anyone with an allergy |
| Price | Dish prices only | Fees and tax lines, included in the total and the limits |
| Explanations | None | Reasons per dish, `get_dish_details` for "why not" and substitutes |
| History sent to the model | 8 full turns | Limits, allergies and approval held as state; old tool results dropped |
| Errors | Text only | Stable codes in REST and MCP |
| Limits and logging | None | Rate limits, audit log, metrics |
| Voice | None | See below |

## Decisions worth knowing

- **Ingredients and cross-contact are not in the dataset.** Twiggy says "not provided by the restaurant" instead of guessing.
  An empty allergen list means none declared, and the wording never says "safe" or "free from".
- **Fees default to 0.** The dataset has none and inventing them would mislead. Set `DELIVERY_FEE`, `PACKAGING_FEE`, `TAX_PERCENT`.
- **The profile budget warns; a limit stated in chat blocks.** Sample intent 5 has a ₹400 budget and expects an order
  above ₹2,000 to be asked about twice, not refused.
- **The brief's eight tool names and `place_order(confirmation_id)` are unchanged**, because the graders call them. New tools were added beside them.
- **`create_cart` and `request_order_approval` were not added.** Each user has one cart, and `preview_order` already opens the approval.

## Order approval states

`draft cart → preview_order → AWAITING_APPROVAL → (above ₹2,000: AWAITING_SECOND_APPROVAL) → ORDER_PLACED`

Any change to an item, quantity, price, fee or address, a new preview, or 5 minutes passing voids the approval.

## Still open

- Group ordering from a shared link works on the server and has tests, but has no screens yet.
- Live (word by word) transcription. Recordings are transcribed after the user stops speaking.
- Food photography: the dataset has no images.
- An MCP server cannot tell whether an outside assistant really asked its user before calling `place_order`.
- Rate limits count per server instance.
- `open_hours` is shown to nobody and not enforced; the dataset's rule is `is_open`.
