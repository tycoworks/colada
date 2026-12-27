# To do

The one list of what's left to build. Each phase is a release that people can use, and one is finished before the next begins. Each piece arrives with its tests, and CI runs them from then on.

## Phase 1: Streaming

GraphQL queries and live subscriptions over your Materialize, installed on Kubernetes with Helm. It replaces tycostream. It's safe to run inside a company, and anyone who can reach the gateway sees everything, since logins come in phase 4.

- [x] The connector, which runs queries and subscriptions on Materialize.
- [x] Materialize in CI, so the connector's tests run there.
- [x] The database, defined once in `app.ts` and passed down through the chart to the connector, which gets a Dockerfile.
- [x] Secrets. The database's password comes from a Kubernetes Secret that the chart names. It's never in `app.ts`, the chart's values, or a log.
- [x] CI builds every image, and checks the chart that `colada build` writes.
- [ ] The gateway, with `schema.yaml`, GraphQL, relationships, and nested rows.
- [ ] The gateway's image and chart. Its chart takes over `schema.yaml`, which the connector's chart holds until then.
- [ ] Refuse a filter whose variable was left out. GraphQL drops that part of the filter, so more rows match than the client meant.
- [ ] Fix the gateway test that sometimes fails, because it reads the log before the line it checks has arrived.
- [x] An app with only reads, whose chart has no worker and needs no Restate.
- [ ] Health checks for the connector and the gateway.
- [ ] Encrypted connections to the database.
- [ ] Only the gateway and the app's own services can reach the connector, since it runs any SQL its login allows.
- [ ] A limit on the size of a subscription's first batch, which is held in memory whole.
- [ ] A test that deploys the hello example. It builds the images, installs the chart with Helm, and calls the app through the cluster, so CI starts a small cluster for it. It replaces `examples/hello/test/hello.test.ts`.
- [ ] positions-app's reads run on colada.
- [ ] Database schemas. The app says which schema each view it reads is in, and which one colada creates its own views in. They can be the same. For now a view is found by its name alone, wherever the login looks first.
- [ ] A view for each distinct subscription. The connector creates it, clients with the same request share it, and it's dropped when the last one leaves. colada then needs one schema in the streaming database where it can create views, so the README can't say that it creates nothing.
- [ ] A client that reconnects carries on from its last position, or gets a clear error if that's too old.
- [ ] A short README that takes someone from nothing to a running app, using the example with only reads.
- [ ] The first release. Polish the repo and drop the commits before the rebuild, c55591a, along with the `prototype` tag. Every commit after it stays, which is why merges into main are fast-forward. Then CI publishes the images and packages, and tycostream gets its last release.

## Phase 2: App code that reads and writes

- [ ] Query and subscribe from app code, through one client library that the gateway shares. A small app streams a view.
- [ ] Mutations that write to Postgres. They're short and run to the end, with `step`, `push`, `after`, and queues, and the state lives in the row. No state machines or events for now.
- [ ] Map the core's terms onto Restate and Temporal. Restate is the only engine for now, but the core shouldn't rule out Temporal.
- [ ] Reading your own writes, without real-time recency. The Materialize adapter turns it on for every connection, which is slow, since it waits for every change Postgres has pending. A change took about 400 ms to show up in Materialize with it, against about 100 ms through a subscription, in tests that also tried the tick at 1 s, 250 ms, and 50 ms. RisingWave has nothing like it (unconfirmed). The other way is a subscription to the one row just written, which has to answer what happens if it misses. Also worth checking whether Materialize could act as a synchronous standby, so a commit with Postgres's `remote_apply` waits until Materialize has it, though a standby that's down stops the primary's commits.
- [ ] Mutations through the gateway.
- [ ] Work started by a view, through Kafka and Restate. positions-app's `limit_breaches` view lists positions over their limit, and each new row starts a handler that records an alert to acknowledge. It tests durable work started once per row, through restarts.
- [ ] Scheduled work. positions-app saves positions and prices at a cutoff, and positions gain day P&L. It tests work that runs exactly once, even if a pod dies at the cutoff.
- [ ] A setting for how long Restate keeps its journal, which is 30 days in the adapter's queue.
- [ ] positions-app's whole trade runs on colada. It splits into handlers, gateway, views, and `enums.ts`, and gets simpler.

## Phase 3: Developer experience

- [ ] Views written in TypeScript, from which `colada build` writes `schema.yaml`.
- [ ] Drizzle tables and views generated from the databases. For now the app writes them by hand.
- [ ] Make clear what the SDK exposes and how it works.
- [ ] Cut the levels of indirection. Exposing Drizzle tables and `PgColumn` to app code stays.
- [ ] Defaults and shortcuts, as a layer on the explicit API.
- [ ] A typed client.
- [ ] Show a mutation's reason in the UI. The gateway reports "Upstream HTTP Error" and keeps the reason deeper in the response.
- [ ] Maybe a state machine on a status column, as a layer on the core.
- [ ] Maybe keep generated files in one folder, such as positions-app's `backend/generated/`.
- [ ] The full docs, with an example for each thing the SDK does. They come last, once the API has settled. CI runs the examples.

## Phase 4: Production

- [ ] Logins, and each user seeing only their own rows. positions-app gets two seed books, and users with a role (trader, approver, or viewer) and their books. Trades record their book, who requested them, and who answered. It tests subscriptions that send each user only their books' rows, a guard that reads the caller so nobody approves their own trade, and a record of who did what.
- [ ] Permissions on columns.
- [ ] Encrypted traffic between services, and rules for which may call which, from a service mesh. Linkerd is the first to try. colada doesn't install one or need one.
- [ ] Metrics and traces.
- [ ] More than one copy of each service, and upgrades while subscriptions are open.
- [ ] A load test against a real Materialize, which also shows what each subscription costs.
- [ ] A guide to an environment that looks like a firm's, which colada only binds to.

## Later

- Orders filled by an outside venue, in positions-app. Limit orders pass the same limit check and go to a stand-in venue over Kafka. Fills come back in parts as trades with an order id, and cancel stops the remainder. It tests a parent with children, a lifecycle driven from outside, a fill delivered twice booking once, and a cancel racing a fill. There's no matching engine, since matching is the venue's job.
- Commit a mutation's write and the work it schedules together, through an outbox table in the app's Postgres. colada would create that table, and it creates nothing in Postgres today, so it needs a decision first.
- Keep a client's subscriptions at one timestamp. A timestamp would be released on a connection only once every subscription on it has passed it, so the slowest one sets the pace. Different clients still see each timestamp at their own pace.
- Let an app define its own materialized views. A Job at deploy time would build them in a copy of the schema and cluster, wait until they catch up, then swap them in, as Materialize's blue/green deploys do with dbt. Read mz-deploy first.
- The connector says which views it has, and whether each one can be queried, streamed, or both. The gateway asks it, in place of reading the views from `schema.yaml`. It fits the first database that can be queried but not streamed, such as Postgres.
- Other databases, such as RisingWave and Feldera.
- Not tested by positions-app yet: changes after booking, such as cancelling, amending, or back-dating a trade, stale prices, business calendars and settlement dates, reconciliation against an outside statement, market data volume, and rebuilding a view after its SQL changes.
