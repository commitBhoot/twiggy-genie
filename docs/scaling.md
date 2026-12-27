# Can we order as fast as the big apps, and do we need Redis?

**Short answer.** Not Redis yet. Twiggy already keeps the menu list in each server's memory for 30 seconds (`catalogue` in `lib/commerce.ts`), which is quicker to reach than Redis. The big apps peak at about 140 to 160 orders a second. Reaching a number like that is possible for a simple order, but theirs do far more work than ours.

Read on 26 December 2026. Our own tests are in [capacity.md](capacity.md); smaller open-source apps are in [reference-projects.md](reference-projects.md).

Labels:

- **[Company]**: the company's own page, filing, or text supplied by the company.
- **[Press]**: a news site reporting a company post or statement.
- **[Our maths]**: we worked it out.
- **†**: the page would not open for us, so we read only a search excerpt. Check it before quoting.

## Our own numbers

Measured on 26 December 2026: four servers, one Postgres and the test program on one laptop. Every person got exactly one order.

| Test | Orders a second | One request, slowest 5% |
|---|---|---|
| 20,000 people in the same moment | 247 (201 before this work) | 789 ms (2,011 ms before) |
| 10,000 people pausing about 10 seconds between steps | 109 | 100 ms (1,517 ms before) |

**What Redis would have changed: very little.** Keeping menus in memory, the job Redis would do, barely moved the result. The big gain came from one slow cart query. Redis would have hidden that query for a while, and carts must be read fresh anyway. The steps are in [capacity.md](capacity.md#6-measured-results).

**Redis for checking an order's status?** Looked at on 27 December 2026. One lookup takes Postgres 0.17 ms (median of 2,000, with 30,000 orders stored), so a faster store has nothing to save. The waste was asking too often: the page's server looked every 2 seconds, although a status changes at known times. It now waits until the next change is due, and 10 seconds at most.

| 100 people each watching one order to the end | Before | Now |
|---|---|---|
| Lookups per order | 85.8 | 24.1 |
| A new status appears after (median) | 1.3 s | 0.1 s |

The price: an order placed or cancelled by another assistant can take up to 10 seconds to show in an open tab, instead of 2. With real restaurants the times are not known ahead; then Postgres `LISTEN/NOTIFY` or Redis messages would be the next step.

The limit we hit was the laptop: with 3,000 requests open at once, Windows refused about 1 person in 10.

## How many orders they take

**Busiest minute**

| Who | Orders a minute | A second [Our maths] | When | Source |
|---|---|---|---|---|
| Swiggy, food only | almost 9,500 | 158 | 31 Dec 2021 | [Press](https://www.orissapost.com/swiggy-receives-9500-orders-per-minute-on-new-years-eve/). An [earlier post that night](https://www.businesstoday.in/latest/corporate/story/new-years-eve-frenzy-swiggy-crosses-2-million-orders-and-counting-317531-2021-12-31) said 9,049 |
| DoorDash | 9,300 | 155 | 9 Feb 2025, Super Bowl | [Company, republished](https://abc17news.com/stacker-lifestyle/2026/01/16/big-game-food-trends-doordash-data-reveals-how-america-eats-on-game-day/), 16 Jan 2026 |
| Zomato | 8,422 | 140 | 31 Dec 2023, 8:06 pm | [Press](https://www.theweek.in/news/biz-tech/2024/01/01/zomato-received-140-orders-every-second-on-new-years-eve-swiggy-says-broke-all-records.html). Its [engineers](https://www.zomato.com/blog/a-tale-of-scale-behind-the-scenes-at-zomato-tech-for-nye-2023/) say 8,400 [Company] |
| Uber Eats | not published | | | We found no figure |

**Average over a whole day or quarter**

| Who | Total | Average a second [Our maths] | When | Source |
|---|---|---|---|---|
| DoorDash, all orders | 993 million | 125 | Jul to Sep 2026 | [Company, SEC filing](https://www.sec.gov/Archives/edgar/data/1792789/000179278926000062/proddashex991-pressrelease.htm) |
| DoorDash | over 5.7 million | 66 | 9 Feb 2025 | [Company, republished](https://abc17news.com/stacker-lifestyle/2026/01/16/big-game-food-trends-doordash-data-reveals-how-america-eats-on-game-day/) |
| Swiggy, food, groceries and dining out | 308 million | 39 (about 25 without groceries) | Apr to Jun 2026 | [Company, shareholder letter](https://www.swiggy.com/corporate/wp-content/uploads/2026/07/Q1-FY2027-Shareholder-letter.pdf) |
| Zomato and Blinkit groceries together | over 7.5 million | 87 | 31 Dec 2025 | [Press](https://www.businesstoday.in/latest/corporate/story/zomato-blinkit-hit-all-time-high-deliveries-on-dec-31-says-deepinder-goyal-amid-gig-worker-protests-509045-2026-01-01) |
| Uber, rides and deliveries together | 4.1 billion trips | about 515 | Jul to Sep 2026 | [Company release, republished](https://investingnews.com/uber-announces-results-for-third-quarter-2026/) |

- **New Year's Eve 2024 and 2025:** we found no total orders-per-minute figure for Zomato or Swiggy. Their real peaks today are probably higher than the table.
- DoorDash now averages 125 a second, so its 2025 peak is probably out of date too. The 2026 total includes Deliveroo, which it bought.
- An order is a small part of the traffic. At its 2023 peak Zomato handled 80.92 million requests a minute [Company], or about 9,600 for every order [Our maths].

## What they use, and whether it would help us

| What they use it for | Would it help Twiggy now? | When |
|---|---|---|
| **Keeping frequent answers in memory.** Zomato ran 35 TB of it (ElastiCache, Amazon's Redis-type service), with 1 billion reads a minute, on [New Year's Eve 2023](https://www.zomato.com/blog/a-tale-of-scale-behind-the-scenes-at-zomato-tech-for-nye-2023/) [Company] | Little. We do this inside each server | Many servers run at once **and** the database is busy re-reading the same menus |
| **Menus.** DoorDash keeps [whole menus in Redis](https://careersatdoordash.com/?p=3058) † [Company]. It now looks in the server's own memory first, [then Redis, then the database](https://www.infoq.com/news/2023/10/doordash-multilayered-cache/) (Oct 2023) [Press] | We have the first of those layers | The list no longer fits in a server's memory, or a menu change must show everywhere at once |
| **Database reads.** Uber serves [over 150 million rows a second](https://www.uber.com/us/en/blog/how-uber-serves-over-150-million-reads/) with Redis in front of its database (Aug 2025) [Company]. Much of the post is about old answers being shown | No. Old prices or allergy data would be a new risk | Never for allergies, approvals or orders |
| **Facts for prediction models.** Swiggy's [rider matching](https://akka.io/blog/2x-latency-improvement-in-swiggy-ml-and-ai-platform) fetches them in batches, with Redis as the example [Company]. DoorDash moved some of its own [out of Redis to save money](https://doordash.engineering/2023/03/21/using-cockroachdb-to-reduce-feature-store-costs-by-75/) † (Mar 2023) [Company] | No. Our models are small | A model needs thousands of lookups for each request |
| **Rate limits.** Uber tried counting in Redis for its database and [dropped it](https://www.uber.com/us/en/blog/from-static-rate-limiting-to-intelligent-load-management/): one more trip, one more thing to fail (Apr 2026) [Company] | Maybe later. Ours are counted per server | See the signal in [capacity.md](capacity.md#5-what-we-left-out-and-when-to-add-it) |
| **Queues.** DoorDash used them for checkout, sending orders to restaurants and rider locations, and [moved to Kafka](https://careersatdoordash.com/?p=2222) † after outages (Sep 2020) [Company]. Zomato's Kafka passed over 450 million messages a minute [Company] | No. Our order calls nobody else | Real payments or restaurants are connected |
| **Turning less important work away.** Uber [drops low-priority requests first](https://www.uber.com/us/en/blog/cinnamon-using-century-old-tech-to-build-a-mean-load-shedder/) (Nov 2023). Zomato has off switches for side features (Feb 2024) [Company] | Yes, the cheapest idea here: under load, pause suggestions and chat, keep ordering | Before any big public launch |
| **Splitting work by city.** Swiggy matches orders to riders one city at a time [Company] | No. We have no riders | One database cannot keep up with writes |
| **Adding servers beforehand and rehearsing.** Zomato tested over 100 services and added machines before the night [Company] | Yes, on a small scale | Before a demo or launch |

**Where the orders themselves are kept: in databases.** Nothing we read describes Redis as the main record of orders.

- **Uber**: [Google Spanner](https://www.uber.com/us/en/blog/building-ubers-fulfillment-platform/) for rides and deliveries (Sep 2021) [Company].
- **DoorDash**: one main Postgres-type database, which [failed for hours](https://www.cockroachlabs.com/blog/aurora-postgres-to-cockroachdb/) on 17 April 2020 at over 1.6 million queries a second. It then moved to CockroachDB, which spreads writes over many machines (Nov 2023, its engineer's talk, written up by the database seller).
- **Zomato**: DynamoDB, Aurora and MongoDB are its main databases [Company]. It does not say which one holds orders.
- **Swiggy**: an older delivery system ran on [MySQL and Redis](https://bytes.swiggy.com/re-architecting-swiggys-logistics-systems-ddf301a29fa0) † until neither could grow further [Company].

We found nothing from these companies' engineers on Redis for carts, sign-in sessions or rider locations. Many articles claim it, but they are guesses by outsiders.

## Honest comparison

Our laptop test reached 247 orders a second, and the big apps peaked at 140 to 158. **This does not mean Twiggy is faster than Zomato.**

| Step in one order | Big apps | Twiggy |
|---|---|---|
| Payment | Real money, through banks that can be slow or fail | None |
| Restaurant says yes | Order is sent to a real kitchen | Simulated by the clock (`statusAt` in `lib/commerce.ts`) |
| Rider | Swiggy scores each order against nearby riders, within a minute per city [Company] | None |
| Live tracking | Riders' phones keep sending locations | Simulated |
| Afterwards | Invoices and payouts: Zomato's billing handles [about 10 million events a day](https://aws.amazon.com/blogs/database/unlocking-performance-scalability-and-cost-efficiency-of-zomatos-billing-platform-by-switching-from-tidb-to-dynamodb/) (Dec 2023) [Company] | None |
| Everyone else browsing | Millions of people at the same time | A small test catalogue and test users |

- Ours is a test of **saving an order safely**. Theirs is a real evening with real food. The rows without a link are common knowledge about these apps, not taken from a source.
- Fair to say: "Twiggy saved 247 simulated orders a second on one laptop, with no duplicates."
- Not fair to say: "Twiggy handles Zomato's load."

## What to do, in order

1. Test the hosted app (Vercel and Neon), since a laptop result does not carry over.
2. Fix whatever that test shows is slowest. On the laptop it was app processor time, which Redis would not fix.
3. Add an off switch for suggestions and chat under heavy load.
4. Add Redis only when a signal in the table above appears.
