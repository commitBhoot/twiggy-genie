# Reference projects

What Twiggy can learn from seven food-ordering references, and what it should leave alone.

## How this was done

Read on 26 December 2026. We read each README, the full file list, the compose files, the schemas, and the order, payment, outbox and saga code.
Nothing was cloned, installed or run. Links point to the exact commit we read.

- **Fact**: seen in a file, with a link.
- **Reading**: what the code should do, judged by reading it. Not tested.
- **Estimate**: our judgement. All cost notes are estimates. We give no money figures because we did not price anything.

Three things apply to most of the list:

- **None of the six repos has a licence file, and GitHub detects none.** With no licence, their code may not be reused. Ideas are fine. Twiggy copied no code.
- **Projects 4, 5 and 6 are close relatives.** Each pair shares 235 or more Java file names, and 75% to 84% of the code lines in the shared files match. They probably follow the same course or template (assumption; none of the READMEs says so). Count them as one opinion, not three.
- **"Production-grade" in a README proved nothing.** Two repos say it and one says "production-ready". We found gaps in the order or payment path of all three.

Twiggy, for comparison: one Next.js app, one Postgres, no broker and no cache server. Placing an order is one SQL statement.
The load test queued 20,000 people at one Postgres and four server processes on one laptop. It reached 247 orders a second with no wrong or duplicate orders, and app processor time was the limit. The numbers are in [capacity.md](capacity.md).

## 1. K2IOT/ftgo

**What it is.** A Java version of "Food to Go", with eight services: gateway, order, consumer, restaurant, kitchen, accounting, delivery and order history. Licence: none.

**Technologies in the code.** Java 21, Spring Boot 3.2, Eventuate Tram sagas, Kafka, MySQL, ScyllaDB, Redis, Debezium, Vault. See the [build file](https://github.com/K2IOT/ftgo/blob/be6e7c6d174c1b2a17d9ede8b6344343b8d23491/build.gradle) and [compose file](https://github.com/K2IOT/ftgo/blob/be6e7c6d174c1b2a17d9ede8b6344343b8d23491/deployment/docker-compose.infra.yml).

**Patterns in the code.**

- Saga run by the order service, with undo steps: [CreateOrderSaga.java](https://github.com/K2IOT/ftgo/blob/be6e7c6d174c1b2a17d9ede8b6344343b8d23491/order-service/src/main/java/net/ftgo/order/saga/CreateOrderSaga.java)
- Outbox row written in the same transaction as the order change: [CreateOrderSagaLocalSteps.java](https://github.com/K2IOT/ftgo/blob/be6e7c6d174c1b2a17d9ede8b6344343b8d23491/order-service/src/main/java/net/ftgo/order/saga/CreateOrderSagaLocalSteps.java#L92-L113)
- A repeated card request returns the first result: [Account.java](https://github.com/K2IOT/ftgo/blob/be6e7c6d174c1b2a17d9ede8b6344343b8d23491/accounting-service/src/main/java/net/ftgo/accounting/domain/Account.java), backed by a [unique column](https://github.com/K2IOT/ftgo/blob/be6e7c6d174c1b2a17d9ede8b6344343b8d23491/accounting-service/src/main/resources/db/migration/V1__create_accounts_and_authorizations.sql)
- Separate read copy for order history: [OrderHistoryEventHandlers.java](https://github.com/K2IOT/ftgo/blob/be6e7c6d174c1b2a17d9ede8b6344343b8d23491/order-history-service/src/main/java/net/ftgo/orderhistory/messaging/OrderHistoryEventHandlers.java)

**What Twiggy can learn.** Put steps that can be undone before the card charge, and steps that can be safely retried after it. Give every payment request an id made from the order id. A repeat should return the first answer, not an error.

**What not to copy.** The service split. Six databases and three brokers exist mainly to rebuild what one transaction already gives Twiggy. Also, the order API [takes the item price from the client](https://github.com/K2IOT/ftgo/blob/be6e7c6d174c1b2a17d9ede8b6344343b8d23491/order-service/src/main/java/net/ftgo/order/api/OrderLineItemRequest.java). Twiggy prices from its own database.

**Limitations and README claims.**

- No real payment. Every card is approved: [Account.java line 94](https://github.com/K2IOT/ftgo/blob/be6e7c6d174c1b2a17d9ede8b6344343b8d23491/accounting-service/src/main/java/net/ftgo/accounting/domain/Account.java#L94).
- The delivery service [uses the Kafka key as the message id](https://github.com/K2IOT/ftgo/blob/be6e7c6d174c1b2a17d9ede8b6344343b8d23491/delivery-service/src/main/java/net/ftgo/delivery/messaging/OrderEventConsumer.java#L45), and [that key is the order id](https://github.com/K2IOT/ftgo/blob/be6e7c6d174c1b2a17d9ede8b6344343b8d23491/deployment/configure-debezium.sh#L40). Reading: a second event for the same order is skipped as a duplicate.
- The [connector script](https://github.com/K2IOT/ftgo/blob/be6e7c6d174c1b2a17d9ede8b6344343b8d23491/deployment/configure-debezium.sh#L31-L35) uses setting names that [Debezium 2.0 renamed](https://debezium.io/blog/2022/10/17/debezium-2-0-final-released/), but the compose file runs 2.4. Reading: events may never leave the outbox.
- Eventuate Tram needs [its own CDC service](https://eventuate.io/docs/manual/eventuate-tram/latest/cdc-configuration.html) to send saga messages. The compose file has none, and its message table appears only in test files. Reading: the sagas may not run outside the tests.
- Claimed but not found: Jaeger and an ELK stack. "Kubernetes" is a namespace, access rules and Istio settings; there are no Deployments and no Dockerfiles.

**Complexity.** Very high. The compose file starts 14 long-running containers before any of the eight services.
**Running cost (estimate).** The highest here. It needs several always-on machines and someone who knows Kafka.

## 2. Rushikesh1234/food-ordering-backend

**What it is.** A Python backend split into auth, restaurant, order, payment, driver, search, notification and analytics services. Licence: none.

**Technologies in the code.** FastAPI, SQLAlchemy, PostgreSQL, Redis, a Kafka client, Elasticsearch and Stripe. See [requirements.txt](https://github.com/Rushikesh1234/food-ordering-backend/blob/d49cc72169a7b1a8777b89ef5807aaa2204ce1a6/requirements.txt). There is no compose file.

**Patterns in the code.**

- Order and outbox row saved in one commit, with an idempotency key in Redis and the database: [create_order_service.py](https://github.com/Rushikesh1234/food-ordering-backend/blob/d49cc72169a7b1a8777b89ef5807aaa2204ce1a6/order_service/logic/create_order_service.py)
- One table of allowed status changes: [order_state_machine.py](https://github.com/Rushikesh1234/food-ordering-backend/blob/d49cc72169a7b1a8777b89ef5807aaa2204ce1a6/order_service/logic/order_state_machine.py)
- Picking a free driver with a row lock that skips locked rows: [consumer.py](https://github.com/Rushikesh1234/food-ordering-backend/blob/d49cc72169a7b1a8777b89ef5807aaa2204ce1a6/driver_service/worker/consumer.py#L60)
- Webhook signature check: [webhooks.py](https://github.com/Rushikesh1234/food-ordering-backend/blob/d49cc72169a7b1a8777b89ef5807aaa2204ce1a6/payment_service/logic/webhooks.py)

**What Twiggy can learn.** The skip-locked trick lets Postgres act as a job queue, so a small queue needs no new server. The unique key in the database is the real guard; Redis in front of it is optional.

**What not to copy.** Redis for idempotency. It adds a second place that can disagree with the database, and here it does:

- The replay check [compares with bytes](https://github.com/Rushikesh1234/food-ordering-backend/blob/d49cc72169a7b1a8777b89ef5807aaa2204ce1a6/order_service/logic/create_order_service.py#L42), but the client is [set to return text](https://github.com/Rushikesh1234/food-ordering-backend/blob/d49cc72169a7b1a8777b89ef5807aaa2204ce1a6/order_service/config/redis_config.py#L15). Reading: until the key expires, a retry gets an error, never the order.
- Consumers [mark an event as done before doing the work](https://github.com/Rushikesh1234/food-ordering-backend/blob/d49cc72169a7b1a8777b89ef5807aaa2204ce1a6/order_service/worker/read_data_consumer.py#L265-L276). If the work fails, the event is lost.

**Limitations and README claims.**

- Reading: neither payment route works. Both return an async call without waiting for it: [orders.py line 59](https://github.com/Rushikesh1234/food-ordering-backend/blob/d49cc72169a7b1a8777b89ef5807aaa2204ce1a6/order_service/api/orders.py#L59) and [stripe_webhook.py line 13](https://github.com/Rushikesh1234/food-ordering-backend/blob/d49cc72169a7b1a8777b89ef5807aaa2204ce1a6/payment_service/api/stripe_webhook.py#L13).
- The route that starts a payment does not check who is calling. Duplicate payment events are [still a to-do](https://github.com/Rushikesh1234/food-ordering-backend/blob/d49cc72169a7b1a8777b89ef5807aaa2204ce1a6/payment_service/logic/payment_processor.py#L16).
- Outbox delivery relies on Debezium, but no Debezium setup is in the repo, only [a comment](https://github.com/Rushikesh1234/food-ordering-backend/blob/d49cc72169a7b1a8777b89ef5807aaa2204ce1a6/order_service/config/kafka_publisher.py).
- RabbitMQ is in the project description and nowhere in the code. The README says "production-grade", but we found no tests.

**Complexity.** High. Eight services, plus Postgres, Redis, Kafka, Elasticsearch and an outbox reader you must add yourself.
**Running cost (estimate).** High. Search and Kafka both want to be always on.

## 3. khongphaiduc/food-ordering-microservices-ddd

**What it is.** "Foodly", a .NET 8 backend with a gateway and seven services. It is the only repo here whose payment provider (PayOS) looks fully connected. Licence: none.

**Technologies in the code.** .NET 8, Ocelot, gRPC, RabbitMQ with MassTransit, SQL Server, PostgreSQL, Redis, SignalR and Jenkins. See [docker-compose.yml](https://github.com/khongphaiduc/food-ordering-microservices-ddd/blob/d9e906cfebc9a7d1f4bbd338f953bbc8271b5a9a/docker-compose.yml).

**Patterns in the code.**

- Outbox and inbox in the order, food and cart services: [order service setup](https://github.com/khongphaiduc/food-ordering-microservices-ddd/blob/d9e906cfebc9a7d1f4bbd338f953bbc8271b5a9a/order-service/OrderService.Infrastructure/Persistence/DependencyInjection.cs#L93-L124)
- Stock taken with one guarded update, so it cannot go below zero: [ReserveProductConsumer.cs](https://github.com/khongphaiduc/food-ordering-microservices-ddd/blob/d9e906cfebc9a7d1f4bbd338f953bbc8271b5a9a/food-service/ProductService.Infrastructure/Consumers/ReserveProductConsumer.cs)
- Unpaid orders cancelled after five minutes: [CheckExpireOrder.cs](https://github.com/khongphaiduc/food-ordering-microservices-ddd/blob/d9e906cfebc9a7d1f4bbd338f953bbc8271b5a9a/order-service/OrderService.Infrastructure/Wokers/CheckExpireOrder.cs)
- `Idempotency-Key` header on order creation: [CreateNewOrder.cs](https://github.com/khongphaiduc/food-ordering-microservices-ddd/blob/d9e906cfebc9a7d1f4bbd338f953bbc8271b5a9a/order-service/OrderService.Infrastructure/ServicesImplements/CreateNewOrder.cs)

**What Twiggy can learn.** "Update only if it is still pending" is a simple, strong guard, and Twiggy already spends confirmations this way. If Twiggy ever tracks stock, use the same guarded update. This repo is also the best list of what goes wrong once real money is involved.

**What not to copy.**

- The webhook [answers OK even when saving the payment failed](https://github.com/khongphaiduc/food-ordering-microservices-ddd/blob/d9e906cfebc9a7d1f4bbd338f953bbc8271b5a9a/payment-service/PaymentService.API/PaymentControllers/PayOSWebhookController.cs#L42-L46). The provider then has no reason to try again, so a paid order can stay unpaid.
- The order code is [the time to the second](https://github.com/khongphaiduc/food-ordering-microservices-ddd/blob/d9e906cfebc9a7d1f4bbd338f953bbc8271b5a9a/order-service/OrderService.Infrastructure/Repository/OrderRepository.cs#L39) and [must be unique](https://github.com/khongphaiduc/food-ordering-microservices-ddd/blob/d9e906cfebc9a7d1f4bbd338f953bbc8271b5a9a/order-service/OrderService.Infrastructure/Models/FoodOrderContext.cs#L43). Reading: only one order can be created per second, across all customers.
- The order is saved first and its outbox events in a second save. A crash in between leaves an order nobody hears about.

**Limitations and README claims.**

- The README says the payment service uses an outbox. Its [setup](https://github.com/khongphaiduc/food-ordering-microservices-ddd/blob/d9e906cfebc9a7d1f4bbd338f953bbc8271b5a9a/payment-service/PaymentService.Infrastructure/Persistence/DependencyInjection.cs) has none. It publishes "paid" before it updates its own table.
- A payment that lands after the five-minute cancel is ignored by the order service. There is a refund table, but we found no code that makes a refund.
- We found nothing that sends the "order completed" event the email service waits for, and the main compose file does not start that service.
- There are 22 tests. None covers order creation or the payment webhook.

**Complexity.** High. Eight programs, two kinds of database, a broker, Redis and file storage.
**Running cost (estimate).** High. SQL Server may also need a paid licence in production (assumption; we did not check).

## 4. devsombrero/Food-Ordering-System

**What it is.** Four Java services (order, payment, restaurant, customer) built to show clean layers, saga and outbox. Licence: none.

**Technologies in the code.** Java 17, Spring Boot, Kafka with Avro and a schema registry, PostgreSQL, Kubernetes files. See the [compose file](https://github.com/devsombrero/Food-Ordering-System/blob/0122330fd69db90a7af8a20eb9748d0d91f70e58/infrastructure/docker-compose/docker-compose-fix.yml).

**Patterns in the code.**

- Saga with a process step and a rollback step: [OrderPaymentSaga.java](https://github.com/devsombrero/Food-Ordering-System/blob/0122330fd69db90a7af8a20eb9748d0d91f70e58/order-service/order-domain/order-application-service/src/main/java/com/devsombrero/food/ordering/system/order/service/domain/saga/OrderPaymentSaga.java)
- Outbox read on a timer: [PaymentOutboxScheduler.java](https://github.com/devsombrero/Food-Ordering-System/blob/0122330fd69db90a7af8a20eb9748d0d91f70e58/order-service/order-domain/order-application-service/src/main/java/com/devsombrero/food/ordering/system/order/service/domain/outbox/scheduler/payment/PaymentOutboxScheduler.java)
- Unique index that stops a saga paying twice: [init-schema.sql](https://github.com/devsombrero/Food-Ordering-System/blob/0122330fd69db90a7af8a20eb9748d0d91f70e58/order-service/order-container/src/main/resources/init-schema.sql#L95)

**What Twiggy can learn.** An outbox can be one table and one timer. It does not need Debezium. A unique index is the cheapest protection against duplicates.

**What not to copy.** The number of layers. One "create order" passes through a controller, a service, a handler, a helper, a mapper and a repository port. That hid a real gap: the [handler](https://github.com/devsombrero/Food-Ordering-System/blob/0122330fd69db90a7af8a20eb9748d0d91f70e58/order-service/order-domain/order-application-service/src/main/java/com/devsombrero/food/ordering/system/order/service/domain/handler/OrderCreateCommandHandler.java) has no transaction around the order save and the outbox save. Reading: a crash in between leaves the order pending for ever. The other two relatives have the missing annotation.

**Limitations and README claims.** The README says order and outbox share one transaction; for order creation they do not. "Payment" only lowers a credit balance in the database, with no lock on that balance. Reading: two orders at the same moment could spend the same credit. Project 5 has the same gap; project 6 fixed it. The timer runs every 10 seconds, so each hop can wait that long. There are 10 real tests and no load test.

**Complexity.** High for what it does. Four services, three Kafka brokers, Zookeeper and a schema registry.
**Running cost (estimate).** Medium to high, mostly Kafka.

## 5. mcartagena/microservices-clean-architecture

**What it is.** The same design as project 4. Its README calls it an educational project, which is accurate. Licence: none.

**Technologies in the code.** Java 17, Spring Boot, Kafka with Avro, Zookeeper, PostgreSQL, Kubernetes files.

**Patterns in the code.**

- Order and outbox saved in one transaction: [OrderCreateCommandHandler.java](https://github.com/mcartagena/microservices-clean-architecture/blob/404a03432e42d3b770e90ae3224a685d4c19e410/food-ordering-system/order-service/order-domain/order-application-service/src/main/java/com/food/ordering/system/order/service/domain/OrderCreateCommandHandler.java#L37)
- Undo when the restaurant refuses: [OrderApprovalSaga.java](https://github.com/mcartagena/microservices-clean-architecture/blob/404a03432e42d3b770e90ae3224a685d4c19e410/food-ordering-system/order-service/order-domain/order-application-service/src/main/java/com/food/ordering/system/order/service/domain/OrderApprovalSaga.java)
- A repeated payment request is recognised and answered again: [PaymentRequestHelper.java](https://github.com/mcartagena/microservices-clean-architecture/blob/404a03432e42d3b770e90ae3224a685d4c19e410/food-ordering-system/payment-service/payment-domain/payment-application-service/src/main/java/com/food/ordering/system/payment/service/domain/PaymentRequestHelper.java)

**What Twiggy can learn.** The payment service re-sends its earlier answer when asked twice. That is the right behaviour for a retry, and Twiggy's `place_order` now does the same: a retry gets `ALREADY_PLACED` with the order it made.

**What not to copy.** The unique indexes on the saga id are [commented out](https://github.com/mcartagena/microservices-clean-architecture/blob/404a03432e42d3b770e90ae3224a685d4c19e410/food-ordering-system/order-service/order-container/src/main/resources/init-schema.sql). Keep that kind of rule in the database, as Twiggy does.

**Limitations and README claims.** The services share one Postgres with separate schemas, so they are less independent than the word "microservices" suggests. "GKE" is a local deployment file and an image push script. Payment is a credit balance. 10 tests, no load test.

**Complexity.** High, as in project 4.
**Running cost (estimate).** Medium to high, mostly Kafka and a Kubernetes cluster.

## 6. ByLuisen/food-ordering-system

**What it is.** The same design again, with a real experiment on top: outbox by timer against outbox by change capture. The README describes the `debezium-cdc` branch, not `main`, so we read both. Licence: none.

**Technologies in the code.** Java 21, Spring Boot, PostgreSQL 14, Kafka API through Redpanda, Kafka Connect with Debezium, JMeter. See [queue.yml](https://github.com/ByLuisen/food-ordering-system/blob/586e2778dcea59f346dd94f2e6effc11d92ea87e/infrastructure/docker-compose/queue.yml).

**Patterns in the code.**

- Outbox through Debezium instead of a timer: [connector script](https://github.com/ByLuisen/food-ordering-system/blob/586e2778dcea59f346dd94f2e6effc11d92ea87e/infrastructure/create-debezium-connectors.sh)
- Saga: [OrderPaymentSaga.java](https://github.com/ByLuisen/food-ordering-system/blob/586e2778dcea59f346dd94f2e6effc11d92ea87e/order-service/order-domain/order-application-service/src/main/java/com/food/ordering/system/order/service/domain/OrderPaymentSaga.java)
- Row lock on a customer's credit: [CreditEntryJpaRepository.java](https://github.com/ByLuisen/food-ordering-system/blob/586e2778dcea59f346dd94f2e6effc11d92ea87e/payment-service/payment-dataaccess/src/main/java/com/food/ordering/system/payment/service/dataaccess/creditentry/repository/CreditEntryJpaRepository.java#L15)

**What Twiggy can learn.** It is the only repo here with saved load test results. It also tried both locking styles and kept the numbers, which were nearly the same. Measure, then choose.

**What not to copy.** Debezium and Kafka Connect. They replace a short timer with two more systems to run and watch.

**Limitations and README claims.** The README says JMeter tested 7,000 concurrent users. We could not find that. The [script](https://github.com/ByLuisen/food-ordering-system/blob/586e2778dcea59f346dd94f2e6effc11d92ea87e/test/performance/scripts/food-ordering-system-load-test.jmx) on that branch starts 10 users, a sister branch starts 1,000, and the [results](https://github.com/ByLuisen/food-ordering-system/blob/586e2778dcea59f346dd94f2e6effc11d92ea87e/test/performance/results/load-test-results.txt) stop at 3,000 records in 68 seconds. That is about 44 a second. It is not a fair race with Twiggy's 120: the machine is unknown and the work differs.

**Complexity.** Highest of the three relatives.
**Running cost (estimate).** High: three brokers, Kafka Connect and four services.

## 7. Aced (formerly Exponent): Design Uber Eats

**We could not read this.** The [lesson](https://www.aced.io/courses/forward-deployed-engineering/system-design-interviews/design-uber-eats) is behind a paid membership. Without an account we saw the title, the course menu and a "Join now to continue learning" panel. The lesson sits in a section called "Event-Driven Systems" and has a video icon.

So we have no findings on its design, numbers, technologies, limitations or cost, and we have not guessed. It is a commercial course, not open source. If the owner has a membership, their own notes can be added here.

## Comparison

| | Services | Data and messaging | Real payment | Outbox holds up when an order is created? | Tests found | Licence | Running cost (estimate) |
|---|---|---|---|---|---|---|---|
| Twiggy | 1 | Postgres | No (simulated) | Not needed | Yes, plus a load script | No licence file | Low |
| 1. K2IOT/ftgo | 8 | MySQL x6, ScyllaDB, Redis, Kafka | No, always approves | Same transaction, but delivery looks broken | 46 test files | None | Very high |
| 2. Rushikesh1234 | 8 | Postgres, Redis, Kafka, Elasticsearch | Stripe, looks broken | Same transaction, but no reader included | None | None | High |
| 3. khongphaiduc | 8 | SQL Server, Postgres, Redis, RabbitMQ | PayOS | No, two separate saves | 22 | None | High |
| 4. devsombrero | 4 | Postgres, Kafka | No, credit balance | No, transaction missing | 10 | None | Medium to high |
| 5. mcartagena | 4 | Postgres, Kafka | No, credit balance | Yes | 10 | None | Medium to high |
| 6. ByLuisen | 4 | Postgres, Redpanda, Debezium | No, credit balance | Yes | 10, plus JMeter | None | High |
| 7. Aced | Not readable | Not readable | Not readable | Not readable | Not readable | Paid course | Not readable |

## What Twiggy takes from this

The main lesson: all six repos use an outbox, and in four of them it has a gap on the path from order to message. The pattern is sound. It is just easy to get wrong, and it is only needed when an order must leave the database. Twiggy's orders do not.

| Idea | Does Twiggy have it? | Add it when |
|---|---|---|
| Idempotency key | Yes. `confirmation_id` is unique on `orders` (`lib/db.ts`) and is spent in one statement. A retry after a lost reply is told which order it already made, and the Approve button gets that order back (`placeOrder` and `approveOrder` in `lib/commerce.ts`). This study found that gap | Done |
| Guarded updates | Yes, in `placeOrder`. `cancelOrder` checks first and updates after | Stock or real payment is added: use the same guard for both |
| Outbox | No | An order must reach another system (payment, restaurant, email) and losing one message is not acceptable. Start with one Postgres table and a timer |
| Queue | No. Order status is worked out from the clock (`statusAt` in `lib/commerce.ts`) | Outside calls measurably slow the order request, or must be retried later. Start with a Postgres table and skip-locked reads |
| Saga | No. One transaction covers everything | An order needs two or more systems that cannot share a transaction, such as a card provider and a restaurant. A status column and undo steps come first, not a framework |
| Redis | No. Rate limits are kept in memory per server (`lib/limit.ts`) | Logs show people getting past the limit by reaching several servers, and a Postgres counter has been measured as too slow |
| Read replica | No | The load test shows database CPU or reads as the limit. Today it is app CPU, so a replica would not help |
| Service split | No | One part needs very different scaling, or separate teams block each other. For now, more copies of the same app is the cheaper fix |

If real payments come first, take these rules from the mistakes above: never answer OK to a webhook that was not saved, make a repeated webhook harmless, and decide what happens when money arrives after the order was cancelled.

Still to measure: the load test on Vercel and Neon. Each process opens at most 5 database connections (`lib/db.ts`), and Neon's pooled address accepts 10,000, so connections should not run out before processor time. See [capacity.md](capacity.md). That is an assumption until tested.
