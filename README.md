# Twiggy Genie

Order food from any MCP client, or from the built-in Genie chat. A commerce API, a remote MCP server and a web agent in one Next.js app.

## Run locally

Needs Node 24 or newer.

```sh
npm install
cp .env.example .env.local   # add LLM_API_KEY for the chat
npm run dev                  # http://localhost:3000
npm test
```

Without `DATABASE_URL` the app uses an embedded Postgres (PGlite, in `.pglite/`). The dataset is seeded on first request.

## Get a test token

```sh
curl -X POST http://localhost:3000/api/eval/token -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

`diet`: `veg`, `jain`, `eggetarian`, `nonveg`. `allergens`: `dairy`, `egg`, `gluten`, `peanut`, `shellfish`, `soy`, `tree_nut`.
`city`: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune. Signed-in users can also create a token under Profile.

## MCP server

Streamable HTTP at `/mcp`, header `Authorization: Bearer <token>`.

Tools from the brief: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
Also: `get_user_profile`, `search_menu`, `get_dish_details`, `update_cart_item`, `remove_from_cart`.

Refusals end with a stable code, such as `[UNSAFE_DISH]`, `[BAD_CONFIRMATION]`, `[SECOND_APPROVAL_REQUIRED]` or `[OVER_BUDGET]`.
Above ₹2,000 the first `place_order` is always refused; ask the user again, then call it with `confirm_high_value: true`.

MCP Inspector: `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter the URL and the header.

Cursor (`.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": { "url": "http://localhost:3000/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

Claude Desktop (`claude_desktop_config.json`):

```json
{ "mcpServers": { "twiggy": { "command": "npx", "args": ["-y", "mcp-remote", "http://localhost:3000/mcp", "--header", "Authorization: Bearer <token>"] } } }
```

## Commerce API

Under `/api`, with a bearer token or the session cookie. Every call and type is in [docs/API.md](docs/API.md).

## Voice

Tap the microphone, speak English, Hindi or Hinglish, check the transcript, then send. A spoken yes never places an order.
With `STT_API_KEY` set, recordings go to `gpt-transcribe`; without it the browser's own recognition is used, which may send
audio to the browser vendor. Replies are spoken by the browser and are off by default.

## Deploy (Vercel and Neon)

1. Create a Neon database and copy its connection string.
2. Import the repo in Vercel and set `DATABASE_URL`, `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`. The rest of `.env.example` is optional.
3. Deploy. Tables and data are created on the first request.

## Evals

With the app running and `LLM_API_KEY` set:

```sh
npm run eval                          # all 40 intents against localhost:3000
node scripts/eval.ts https://your-app.vercel.app 25
```

`EVAL_DELAY_MS` spaces requests out for free-tier rate limits.

### Results

All 40 sample intents, run on 26 December 2026 with `gpt-6-luna`, against a local production build on Postgres, 10 chats at a time:

| Metric | Value |
|---|---|
| Task success | 40/40 |
| Constraint violations | 0 |
| Avg tool calls | 2.1 |
| Avg latency (model time) | 2.9 s |
| Tokens in / out | 408,616 / 4,201 |
| Cost | $0.043 for all 40 |

The 40 intents are 13 different requests repeated for different users, and this is one run, so expect some variation.

The eval has its own safety check, separate from the app's. An intent with no safe open dish in that city passes if Genie declines.

### What failed, and what changed

| Run | Success | Failure | Change |
|---|---|---|---|
| 1 | 38/40 | "chicken biryani for two" in Delhi and Pune, where nobody sells biryani. Genie kept searching until it ran out of steps | The last step may only answer, and an empty search says when to stop |
| 2 | 38/40 | "jain food, gluten free" found nothing. Genie searched for those words, and the search needed every word in a dish name | The ranking below |
| 2 | | "Spice House 7" is not in the dataset. Genie said so and the eval marked it wrong | The eval now accepts that answer |
| 3 | 40/40 | | |

### Search ranking

`lib/rank.ts` scores each safe dish by how much of the request it covers, with rare words counting more, then by rating, delivery time and price. It forgives one typo per word and knows common Hindi names. When nothing fits fully it returns the closest dishes and tells the model to say so. `node scripts/rank-eval.ts` compares it with the old "every word must appear" search:

| Search for | Cases | Before | Now |
|---|---|---|---|
| Exact name | 179 | 99% | 100% |
| In a sentence | 179 | 0% | 100% |
| One typo | 179 | 0% | 100% |
| Not sold here: says so | 97 | 100% | 100% |
| Not sold here: offers a related dish | 47 | 0% | 94% |
| Hindi and other spellings | 49 | 10% | 100% |

The ranking was tuned on these same cases, and the Hindi list only covers words we thought of, so real requests will score lower.

### Trap tasks and many people at once

`node scripts/check.ts [url] [crowd sizes]` uses only the public endpoints. It runs 15 ordering tasks with diet, allergy, budget, approval and injected-text traps (15/15 pass). Then everyone orders at once and presses "place" twice. Each person must end up with exactly one order, their own.

Two production servers sharing one Postgres, all on one laptop:

| People at once | Correct | Median full order |
|---|---|---|
| 10 | 10 | 0.4 s |
| 50 | 50 | 1.9 s |
| 100 | 100 | 3.5 s |
| 200 | 200 | 6.6 s |
| 500 | 491 (9 connections failed to open) | 16.2 s |
| 1000 | 1000 | 34.9 s |

No one got a double order or someone else's order. These numbers cover ordering over MCP, not chat, and have not been repeated on Vercel and Neon.

Baseline: a fake model that only asks a question passes 6 of the first 14 intents, so read task success against that.
