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

Not run yet: it needs a model key.

The eval has its own safety check, separate from the app's. An intent with no safe open dish in that city passes if Genie declines.

Baseline: a fake model that only asks a question passes 6 of the first 14 intents, so read task success against that.
