# Capacity and cost

How many people Twiggy can serve, what would break first, and what it would cost each month.

## 1. How to read this

- **Measured**: a real run produced this number.
- **Estimate**: worked out from the code, a price page and stated assumptions. It can easily be wrong by two times or more.
- **Not tested**: nobody has tried it. Load on Vercel and Neon is not tested; the 15 trap tasks pass there.

**20,000 people at once is not 20,000 requests a second.** People read before they tap:

- 20,000 people, one tap every 10 seconds each: 20,000 ÷ 10 = **2,000 taps a second**.
- 20,000 requests a second needs all of them to tap in the same second.
- The laptop test was a queue: 20,000 people × 7 requests = 140,000 requests, finished in about 100 seconds, so about 1,400 a second.

## 2. Workload models (all estimates)

### Database queries per action

Counted by reading the code. Each query is its own database transaction.

| Action in the web app | Queries | Of which writes |
|---|---|---|
| Open the app (7 requests) | about 22 | 0 |
| List or search restaurants | 4 | 0 |
| Open a menu | 4 | 0 |
| Add to cart, or change it | 9 | 2 |
| Preview | 7 | 2 |
| Approve, then refresh the cart | 12 | 3 |
| One Genie message (2 tool calls) | about 16 | about 6 |
| Tab open, no order on the way | 1 every 10 s | 0 |
| Tab open, order on the way | 1 every 10 s, and 1 at each status change | 0 |

An order is "on the way" for 3 minutes in the simulator. Watching it costs about 24 queries (measured on 27 December with 100 people watching; it was 86). The tables below were worked out before this change, with a check every 2 seconds, so they are too high for open tabs. Real 30-minute deliveries would cost about ten times more.

### Load per 1,000 people at once

For 20,000 people multiply by 20. For 100, divide by 10.

| Workload | Requests/s | Reads : writes | Orders/s | Transactions/s | DB connections open | App data sent | AI chats at once |
|---|---|---|---|---|---|---|---|
| Browsing | 120 | all reads | 0 | 510 | 10 | 1.5 MB/s | 0 |
| Search | 220 | all reads | 0 | 910 | 20 | 5 MB/s | 0 |
| Cart | 120 | 4 : 1 | 0 | 1,010 | 10 | 0.1 MB/s | 0 |
| Checkout | 140 | 5 : 1 | 20 | 830 | 15 | 0.7 MB/s | 0 |
| AI heavy | 60 | 2 : 1 | 3 | 690 | 10 | 0.7 MB/s | about 107 |
| Lunch rush | 130 | 37 : 1 | 2 | 680 | 15 | 1 MB/s | about 2 |
| One-restaurant rush | 145 | 4 : 1 | 25 | 910 | 15 | 0.2 MB/s | 0 |

Assumptions:

- One tap every 10 seconds, and every tab open. A search sends 2 requests, because people pause while typing.
- **Checkout**: 5 steps, so 50 seconds per order: 1,000 ÷ 50 = 20 orders a second. **One-restaurant rush**: people start at the menu, so 4 steps and 25 a second. While buyers keep arriving, those who have ordered are extra: about 1,800 and 2,200 more transactions a second.
- **AI heavy**: one message every 30 seconds, so 33 a second. A reply takes 3.2 seconds (measured), and 33 × 3.2 = 107 chats at once. One message in ten ends in an order.
- **Lunch rush**: 540 people browse for 90 seconds each, 100 check out and 360 watch an order. That is 6 visits a second. One in three orders, and one in ten sends Genie a message.
- **Connections**: 5 per server copy. A request uses 10 ms of processor time (the laptop suggests about 5) and a copy is kept 60% busy.
- **Data** is before compression, without photos and page files. Those add about 2 MB/s in the lunch rush.

In a one-restaurant rush, orders do not block each other, because no shared row such as a stock count is updated (from reading the code). Nothing stops a kitchen from getting more orders than it can cook.

## 3. What to run, and what breaks first (estimates, not tested)

All three rows use the lunch rush mix.

| | Low | Medium | Peak |
|---|---|---|---|
| People at once | 20 | 1,000 | 20,000 |
| Requests/s | 3 | 130 | 2,600 |
| Transactions/s | 14 | 680 | 13,600 |
| Orders/s | under 0.1 | 2 | 40 |
| Server copies on Vercel | 1 | about 3 | about 43 |
| DB connections | 5 | 15 | 215 |
| Neon size (CU, about 4 GB of memory each) | 0.25 | 1 to 2 | 8 or more, a guess |
| Likely to break first | Servers and database in different regions | Database load from open tabs | App processor time, then database load from open tabs |

The laptop reached 247 orders a second, above the 40 needed at peak. But it handled about 1,700 requests a second, and peak needs about 2,600. **So 20,000 people at once is not proven.**

Weak points, most urgent first:

1. **Region.** Vercel runs code in [Washington unless told otherwise](https://vercel.com/docs/regions). [Neon has no region in India](https://neon.com/docs/introduction/regions); Singapore is the nearest. `vercel.json` puts Vercel in Singapore (`sin1`); choose `aws-ap-southeast-1` in Neon. If they are an ocean apart, each query waits about 0.2 s (estimate). Adding to the cart, 9 queries, would take about 2 s, and one copy could serve only about 5 requests a second.
2. **City trends (fixed).** Each app open used to read up to 5,000 recent orders for the city, about 0.85 MB. Each server copy now remembers the answer for 5 minutes (`popularNow` in `lib/taste.ts`).
3. **OpenAI limits.** At about 10,900 tokens a chat request, the [lowest paid tier](https://developers.openai.com/api/docs/models/gpt-6-luna) (2 million tokens a minute) allows about 180 a minute. The lunch mix reaches that at about 5,000 people. AI heavy use by 1,000 people needs the top tier. We do not know which tier the account has.
4. **Many copies starting together.** Each new copy re-runs the table setup in `lib/db.ts`, one at a time, and briefly locks the orders table. From reading the code; the effect is not tested.
5. **Ten-second limit.** A request that waits more than 10 seconds for a database connection now gets an error (`lib/db.ts`). In a very long line, people would see errors, not only slow answers. It did not happen with 20,000 people and 1,000 open requests.

### Do connection limits matter with 5 per copy?

**Not if you use Neon's pooled address** (the host name contains `-pooler`). With the direct address, they can.

| Neon address | Limit in the [Neon docs](https://neon.com/docs/connect/connection-pooling) | Copies that fit at 5 each |
|---|---|---|
| Direct, 0.25 CU | about 105 usable | 21 |
| Direct, 1 CU | 450, a few reserved | about 88 |
| Pooled, any size | 10,000 | 2,000 |

- The pooler accepts 10,000 connections but does not run 10,000 queries at once. At 0.25 CU about 100 run together and the rest wait.
- We found no published Vercel limit on database connections. Each copy may hold [1,024 open files and connections](https://vercel.com/docs/functions/limitations), and every open tab probably uses one. 20,000 tabs would then need at least 20 copies.
- Vercel advises [`attachDatabasePool`](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#database-connection-pool-management), so that a paused copy closes its idle connections. Twiggy does not use it yet.

## 4. Monthly cost (estimates)

Prices read on 26 December 2026, in US dollars, before tax:

| Service | Price used |
|---|---|
| [Vercel Pro](https://vercel.com/docs/plans/pro-plan) | $20 a month, including $20 of usage |
| [Vercel functions, Singapore](https://vercel.com/docs/pricing/regional-pricing/sin1) | $0.16 per processor hour, $0.0133 per GB-hour of memory, $0.27 per GB sent by functions |
| [Vercel function calls](https://vercel.com/docs/functions/usage-and-pricing) | $0.60 per million |
| [Vercel delivery, flat rate](https://vercel.com/docs/pricing/flat-rate-cdn) | 1 million requests included; $20 for 10 million; up to $300 for 150 million |
| [Vercel delivery, pay per use, Mumbai](https://vercel.com/docs/pricing/regional-pricing/bom1) | $2.20 per million requests, $0.20 per GB |
| [Neon Launch](https://neon.com/pricing) | $0.106 per CU-hour, $0.35 per GB stored, 500 GB sent out included, then $0.09 per GB |
| [OpenAI gpt-6-luna](https://developers.openai.com/api/docs/pricing) | $0.10 per million tokens in, $0.50 per million out |

One chat request costs about **$0.0011**: the 40-request eval used 435,760 tokens in and 4,065 out, or $0.046 in total (measured tokens × listed price). Repeated text is billed at different rates, so the real bill may differ.

| | Low | Medium | Peak, every day |
|---|---|---|---|
| Visits a month | 65,000 | 3.2 million | 65 million |
| Orders a month | 22,000 | 1.1 million | 22 million |
| Vercel | $45 | $965 | $18,700 |
| Neon | $20 | $385 | $7,250 |
| OpenAI | $7 | $370 | $7,400 |
| **Total** | **about $70** | **about $1,700** | **about $33,000** |

- This assumes the busiest hour is one fifth of a day's visits, every day of the month. A visit makes about 21 app requests and 40 file requests, and sends 0.4 MB to the phone.
- If only one day a month is a peak day and the rest are medium, the total is about $2,800.
- At medium and peak, most of the Vercel bill is delivery. Medium makes about 200 million requests, above the biggest flat-rate tier (150 million), so we used pay-per-use prices: about $700. With 25 file requests a visit instead of 40 it would fit the $300 tier.
- These figures were worked out before the city trends fix. The old query was about $250 of the medium Neon bill and $5,000 at peak, so expect less.
- An open tab checks for orders about every 10 seconds, so neither the server nor the database can sleep. The low figures assume both are awake all month.
- The low level does not fit Neon's free plan: it needs about 180 CU-hours and 60 GB sent out, and the plan has 100 and 5.
- The Neon size at each level is a guess until it is tested. Volume discounts are not included.
- **No price found or checked**: voice transcription (`gpt-transcribe` was not in the parts of OpenAI's price page we read), weather lookups, taxes, support plans.

## 5. What we left out, and when to add it

The reasons are in [reference projects](reference-projects.md#what-twiggy-takes-from-this). This table adds the number to watch.

| Not used | Why not now | Measured signal that changes this |
|---|---|---|
| Redis | Menus are already in each server's memory, which is closer than Redis. Orders must be read from the database anyway. See [scaling.md](scaling.md). Rate limits are counted per server copy | Logs show people passing the limit through several copies, **and** a Postgres counter has been measured as too slow |
| Queue | Placing an order calls no outside system. Status comes from the clock | Outside calls add more than about 0.5 s to the slowest 5% of orders, or must be retried later. Start with a Postgres table |
| Kafka or RabbitMQ | There are no messages to send | A Postgres queue is in use, and its backlog keeps growing at busy times |
| Microservices | One app is simpler, and more copies of it is the cheaper fix | One part needs very different scaling, or separate teams block each other |
| Read replica | On the laptop, app processor time was the limit, not the database | Neon's processor stays above about 70% at busy times, mostly from reads, now that open tabs ask less often |

The 0.5 s and 70% are our starting points, not measurements.

## 6. Measured results

All on one laptop (i5-11260H, 12 threads, 16 GB) on 26 December 2026: four server processes, one Postgres and the test program itself. Each person makes 7 requests over MCP: sign up, search, add, preview, place, place again, list orders.

**Everyone at the same moment** (a queue, the worst case):

| People | Correct | Errors | Full order, median | p95 | p99 | Orders/s | Requests/s | One request, median | p95 | p99 |
|---|---|---|---|---|---|---|---|---|---|---|
| 500 | 500 | 0 | 2.7 s | 2.8 s | 2.8 s | 177 | 1,242 | 468 ms | 659 ms | 716 ms |
| 3,000 | 3,000 | 0 | 12.1 s | 12.6 s | 12.6 s | 239 | 1,670 | 581 ms | 945 ms | 1,039 ms |
| 10,000 | 10,000 | 0 | 37.6 s | 39.2 s | 39.3 s | 254 | 1,780 | 558 ms | 823 ms | 950 ms |
| 20,000 | 20,000 | 0 | 77.3 s | 80.5 s | 80.7 s | 247 | 1,732 | 579 ms | 789 ms | 876 ms |

At most 1,000 requests are open at a time, and the rest wait their turn. "One request" does not count that wait; "full order" does.

**Where it breaks.** With 10,000 people and more requests open at once, connections fail on the laptop. The servers logged no errors:

| Open at once | People who finished | What the others got |
|---|---|---|
| 1,000 | 10,000 | |
| 2,000 | 9,816 | Connection timed out, or the laptop ran out of ports |
| 3,000 | 9,017 | Connection refused by Windows |
| 6,000 | 5,370 | Connection failed (the run did not record how) |

A hosting platform accepts connections in its own way, so this limit has to be measured again on Vercel.

**Pausing 10 seconds on average before each step** (closer to real people; a full order includes about 50 seconds of pauses):

| People | Correct | Errors | Orders/s | Requests/s | One request, median | p95 | p99 |
|---|---|---|---|---|---|---|---|
| 2,000 | 2,000 | 0 | 23 | 160 | 6 ms | 15 ms | 18 ms |
| 5,000 | 5,000 | 0 | 54 | 379 | 7 ms | 18 ms | 26 ms |
| 10,000 | 10,000 | 0 | 109 | 760 | 19 ms | 100 ms | 191 ms |

| Target | Result |
|---|---|
| Ordinary request, p95 under 1 s | Met with 10,000 people pausing (100 ms), on one laptop |
| Cached reads, p95 under 300 ms | Not measured separately |
| No duplicate order | Met: 0 in every run |
| No order without approval | Met: 800 forged approvals refused. The failure tests did find that a large order could skip its second approval; it was fixed and has a test |
| No lost order after a crash | Met: 300 people, one server killed, 300 orders |
| Works when the AI is down | Browsing, cart and approval use no model. Not tested under load |

**What changed the speed.** Before, 20,000 people took 162.6 s (p95 166.3 s) at 120 orders a second. Four changes, in order:

1. Describing the MCP tools once, not for every request: 201 orders a second.
2. Keeping restaurants and dishes in each server's memory for 30 seconds. On its own this made little difference.
3. Letting requests that arrive together share one trip to the database for the sign-in check and the safety log: 214 with 5,000 people.
4. Fixing the cart query. Postgres sometimes read every user to find one cart: 3.4 ms on average with 30,000 users, and slower with each sign-up. It now takes 0.05 ms, and speed no longer drops as data builds up.

Reusable query plans were tried and left out: 4% faster, within the normal variation between runs, and they can fail behind Neon's pooler after a column is added.

**What limits it now.** Processor time in the app servers, spread thinly: no single function takes more than 5%. The next step is more copies, not more parts.

**Failure tests** (`scripts/failures.ts`, 8 of 8 pass): 20 presses at once, two previews at once, a killed server, cut connections, tables locked for 10 s, the database stopped for 10 s, cancel races, forged approvals.

**Not tested**: load on Vercel and Neon, separately or together; the web app, open tabs or chat under load; steady network delay. Before relying on section 3, run `CHECK_THINK=10 node scripts/check.ts <url>` against the hosted app and watch Neon's processor and connection graphs.
