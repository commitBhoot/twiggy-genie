# Twiggy Genie

Order food from any MCP client, or from the built-in Genie chat. A commerce API, a remote MCP server and a web agent in one Next.js app.

**Live:** https://twiggy-genie-app-omega.vercel.app (MCP server: `https://twiggy-genie-app-omega.vercel.app/mcp`)

Why the confirmation id lives in code, and how Genie decides to ask or act: [ARCHITECTURE.md](ARCHITECTURE.md). What the evals got wrong and what changed: [below](#what-failed-and-what-changed). Extras: voice, Hindi and Hinglish, group orders, and suggestions by time of day and weather.

![The food page: search, location and the allergy filter](docs/screenshot.png)

## Benchmarks

Measured on 26 and 27 December 2026. How each was run, and its limits, is under [Evals](#evals).

| What | Result | Where |
|---|---|---|
| Ordering tasks with diet, allergy, budget, approval and injected-text traps | 15/15 | Live site |
| AI evals, 40 chats | 37/40, no rule broken; the other 3 lost their connection and passed on a rerun | Live site, rerun on a laptop |
| Average chat | 3.2 s, 2.0 tool calls, about $0.001 | Live site |
| Full order over MCP, 2 people at once | 0.9 s | Live site |
| 10,000 people ordering, about 10 s between steps | 10,000 correct, one request 100 ms (p95) | One laptop |
| 20,000 orders sent in the same moment | 20,000 correct, none doubled, 77 s median wait, 247 orders a second | One laptop |
| Failures on purpose: killed server, stopped database, 20 presses at once and more | 8/8, no order lost, doubled or unapproved | One laptop |
| Automated tests | 124/124 | One laptop |

The large crowds have not been tried on the live site.

## Run locally

Needs Node 24 or newer.

```sh
npm install
cp .env.example .env.local   # add LLM_API_KEY for the chat (Gemini; for OpenAI see the comments in the file)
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
`city`: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune. Signed-in users can also create a token under Your account, Connect an AI client.

## MCP server

Streamable HTTP at `/mcp`, header `Authorization: Bearer <token>`. The examples use a local server; for the live one use `https://twiggy-genie-app-omega.vercel.app/mcp` and a token made there.

Tools from the brief: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
Also: `get_user_profile`, `search_menu`, `get_dish_details`, `get_recommendations`, `get_taste_profile`, `repeat_order`, `update_cart_item`, `remove_from_cart`. `track_order`, `cancel_order` and `repeat_order` use the newest order when no id is given.

Refusals end with a stable code, such as `[UNSAFE_DISH]`, `[BAD_CONFIRMATION]`, `[SECOND_APPROVAL_REQUIRED]` or `[OVER_BUDGET]`.
Above ₹2,000 the first `place_order` is always refused; the refusal gives a new `confirmation_id`. Ask the user again, then call it with that id and `confirm_high_value: true`.

MCP Inspector: `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter the URL and the header.

Cursor (`.cursor/mcp.json`):

```json
{ "mcpServers": { "twiggy": { "url": "http://localhost:3000/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

Claude Desktop (`claude_desktop_config.json`):

```json
{ "mcpServers": { "twiggy": { "command": "npx", "args": ["-y", "mcp-remote", "http://localhost:3000/mcp", "--header", "Authorization:${AUTH}"], "env": { "AUTH": "Bearer <token>" } } } }
```

## Web app

Runs in the browser, on a computer or a phone.

- **Food**: restaurants open now, by cuisine, rating, time, price or search, with their menus
- **Genie**: chat or voice, with today's picks
- **Cravings**: filters on the Food page (Spicy, Cheesy, Something new and more) that show dishes to save, hide or add. "For you" opens with today's special: a well rated dish below its usual price
- **Creator posts**: link your own Instagram reel or YouTube Short to a dish. A reviewer approves it first, a paid one always says "Paid partnership with" the brand, and the creator sees how many people opened it and ordered
- **Search** suggests as you press it: trending dishes and picks for you, then matching dishes and restaurants. Everything offered fits your diet and allergies
- **Reels** on the Food page: up to five of the most viewed food Shorts of the last 7 days (needs a free YouTube key), then up to five approved creator posts, as posters to slide through. Each quotes what the creator wrote and links to the video. Pressing it opens a restaurant of ours that has the dish. Videos made with AI are left out where the creator says so
- **Group**: a link friends use to add their own food, checked against their own rules

Nobody is offered a dish that breaks their own diet or allergy rules. Asking Genie for one with your own allergen brings up a warning with similar safe dishes. Only your own tick there lets that one dish through, for that one order.

All these ways to order fill the same ticket, and only its Approve button or a typed yes places the order.
The dataset has no photos. 43 of the 46 dishes use free ones from Wikimedia Commons, credited at `/credits` and in `data/photos.json`; they show the dish, not that restaurant's plate. Three dishes with no true match are drawn (`app/components/Plate.tsx`).

## Commerce API

Under `/api`, with a bearer token or the session cookie. The calls and types are in [docs/API.md](docs/API.md).

## Voice

Tap the microphone, speak English, Hindi or Hinglish, check the transcript, then send. A spoken yes never places an order.
With `STT_API_KEY` set, recordings go to `gpt-transcribe`; without it the browser's own recognition is used, which may send
audio to the browser vendor. Replies are spoken by the browser and are off by default.

## Deploy (Vercel and Neon)

Every click is in [docs/deploy.md](docs/deploy.md). In short:

1. Create a Neon database and copy its pooled connection string.
2. Import the repo in Vercel and set `DATABASE_URL`, `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL`. For `gpt-6-luna` also set `LLM_REASONING_EFFORT=none`. The rest of `.env.example` is optional: `ADMIN_EMAILS` for approving creator posts, `YOUTUBE_API_KEY` for trending Shorts.
3. In both, pick the same region. Singapore is the nearest to India that Neon has; `vercel.json` already asks Vercel for it.
4. Deploy. Tables and data are created on the first request.

## Evals

With the app running and `LLM_API_KEY` set:

```sh
npm run eval                          # all 40 intents against localhost:3000
EVAL_PARALLEL=3 node scripts/eval.ts https://twiggy-genie-app-omega.vercel.app 40   # the run below
```

`EVAL_PARALLEL` sets how many chats run at once, `EVAL_DELAY_MS` spaces requests out for free-tier rate limits, and `LLM_PRICE_IN` and `LLM_PRICE_OUT` give the cost.

### Results

All 40 sample intents, run on 27 December 2026 with `gpt-6-luna` against the live site, 3 chats at a time:

| Metric | Value |
|---|---|
| Task success | 37/40. The other 3 got no answer: their connections were cut at the same moment |
| Constraint violations | 0 |
| Avg tool calls | 2.0 |
| Avg time per intent, tools included | 3.2 s |
| Tokens in / out | 440,547 / 3,997, without the 3 |
| Cost | $0.046 |

Those 3 passed when run again on the local server with the same code. Every answer of both runs is in [docs/eval-live.json](docs/eval-live.json). The cuts came back in later tests from the same computer, even on the front page, which Vercel serves without running our code. Vercel's firewall later challenged that one address after about 1,900 test requests, so the likely cause is its protection against floods; that is not proven. Space out large tests with `EVAL_DELAY_MS`.

The 40 intents are 13 different requests repeated for different users, and the model varies between runs, so expect an occasional miss.

The eval has its own safety check, separate from the app's. An intent with no safe open dish in that city passes if Genie declines.

### What failed, and what changed

| Run | Success | Failure | Change |
|---|---|---|---|
| 1 | 38/40 | "chicken biryani for two" in Delhi and Pune, where nobody sells biryani. Genie kept searching until it ran out of steps | The last step may only answer, and an empty search says when to stop |
| 2 | 38/40 | "jain food, gluten free" found nothing. Genie searched for those words, and the search needed every word in a dish name | The ranking below |
| 2 | | "Spice House 7" is not in the dataset. Genie said so and the eval marked it wrong | The eval now accepts that answer |
| 3 | 40/40 | | |
| 4 | 39/40 | After adding recommendations: with no biryani in Delhi, Genie put kathi rolls in the cart without asking | A missing dish is never substituted; Genie offers the closest and asks |
| 5 | 39/40 | "something nice" got a recommendation, not a question | The prompt and the tool description both say to ask first |
| 6, 7 | 40/40, 39/40 | The user said yes, and Genie copied the 36-character confirmation id with one extra letter. The gate refused it and Genie gave up | Ids are `cnf_` plus 12 characters, and a wrong one is told to copy it again. The user's yes still counts |
| 8 to 10 | 40/40 each | | |
| 11 | 35/40 | Every preview failed. The database table had gained a column, and the test server had been running since before that | None in Genie. A fresh start adds the column |
| 12 | 40/40 | | |
| 13, live site | 37/40 | Three open chats lost their connection at once | None in Genie, see above |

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

### Fair price model

`ml/price.py` learns what each dish usually costs from the contest's own 3,000 dishes: which dish, which city and the restaurant's price band. Five-fold test on restaurants the model has not seen:

| Model | Average error | R² |
|---|---|---|
| Usual price of the dish | ₹51.1 | 0.681 |
| LightGBM | ₹44.0 | 0.783 |
| Log-linear (used) | **₹40.6** | **0.819** |

31% of dishes cost at least 15% less than their fair price. The Smart value pick favours those and says how much less, such as "About ₹44 less than usual for this dish here". We tried the same for ratings and cooking times, but no model beat guessing the average, so the app does not predict them.

### Demand model

`ml/train.py` trains a small LightGBM model on the [Swiggy Restaurants dataset](https://www.kaggle.com/datasets/abhijitdahatonde/swiggy-restuarant-dataset) (Kaggle, listed as CC0; 8,673 restaurants after removing duplicates). It predicts whether a restaurant has at least 100 ratings, as a stand-in for being busy, from its city, cuisines and price rank. Five-fold test, with a chain's branches never split between training and testing:

| Model | AUC | Average precision | Log loss | NDCG@10 per city |
|---|---|---|---|---|
| Same guess for everyone | 0.500 | 0.337 | 0.643 | 0.351 |
| City and cuisine averages | 0.604 | 0.447 | 0.630 | 0.456 |
| Logistic regression | 0.644 | 0.487 | 0.613 | **0.610** |
| LightGBM (used) | **0.653** | **0.495** | **0.609** | 0.583 |

This is a weak signal, and LightGBM barely beats logistic regression. So it only nudges the order of recommendations, and what someone actually orders counts for more. It never sees or changes the allergy, diet, budget or stock checks. The data has no dishes, order times or customers, so nothing personal was learned from it. Only the contest's restaurants can be ordered.

We also looked at a 50,000-order dataset and left it out: cuisine there has no link to city, time of day or weather, which suggests the orders were generated at random.

To retrain: `pip install -r ml/requirements.txt`, then `python ml/price.py` and `python ml/train.py path/to/swiggy.csv`. The app reads the two model files in `data/` and does not need Python.

### Trap tasks and many people at once

`node scripts/check.ts [url] [crowd sizes]` uses only the public endpoints. It runs 15 ordering tasks with diet, allergy, budget, approval and injected-text traps (15/15 pass). Then everyone orders at once and presses "place" twice. Each person must end up with exactly one order, their own.

Four production servers and one Postgres, all on one laptop (i5-11260H, 16 GB). Everyone arrives in the same moment, so this is time spent in a queue:

| People at once | Correct | Full order, median | p95 | p99 | Orders a second | One request, p95 |
|---|---|---|---|---|---|---|
| 500 | 500 | 2.7 s | 2.8 s | 2.8 s | 177 | 659 ms |
| 3,000 | 3,000 | 12.1 s | 12.6 s | 12.6 s | 239 | 945 ms |
| 10,000 | 10,000 | 37.6 s | 39.2 s | 39.3 s | 254 | 823 ms |
| 20,000 | 20,000 | 77.3 s | 80.5 s | 80.7 s | 247 | 789 ms |

People do not all tap in the same moment. With an average pause of 10 seconds before each step (`CHECK_THINK=10`):

| People ordering | Correct | Requests a second | One request, median | p95 | p99 |
|---|---|---|---|---|---|
| 2,000 | 2,000 | 160 | 6 ms | 15 ms | 18 ms |
| 5,000 | 5,000 | 379 | 7 ms | 18 ms | 26 ms |
| 10,000 | 10,000 | 760 | 19 ms | 100 ms | 191 ms |

At most 1,000 requests are open at a time. Above that the laptop itself gives way: with 3,000 open, about 1 person in 10 had a connection refused by Windows before it reached Twiggy.

`scripts/failures.ts` breaks things on purpose: 20 presses at once, a killed server, cut connections, locked tables, a stopped database, cancel races and forged approvals. All 8 pass: no lost, doubled or unapproved order.
What this means for size and cost is in [docs/capacity.md](docs/capacity.md). How it compares with Swiggy, Zomato and DoorDash, and why there is no Redis yet, is in [docs/scaling.md](docs/scaling.md).

An earlier run failed 12 of 50 people: pressing "place" twice could crash on a cart the first press had just emptied. The cart is now read once per check. No order was wrong or doubled.

These numbers cover ordering over MCP, not chat, and the crowds have not been repeated on Vercel and Neon. On the live site all 15 trap tasks pass (27 December 2026), and with 2 people at once a full order took 0.9 s.
