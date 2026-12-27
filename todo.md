# To do

The one list of what's left to build. Each phase is a release that people can use, and one is finished before the next begins. Each piece arrives with its tests, and CI runs them from then on. Before building any of it, check what the libraries we use already do, and add only what's missing.

## Phase 0: Replace tycostream

GraphQL queries and live subscriptions over your Materialize, installed on Kubernetes with Helm. It covers what happens when everything works. Logins, and what happens when something fails, come in phase 2, so until then anyone who can reach the gateway sees everything.

- [x] The connector, which runs queries and subscriptions on Materialize.
- [x] Materialize in CI, so the connector's tests run there.
- [x] The database, defined once in `app.ts` and passed down through the chart to the connector, which gets a Dockerfile.
- [x] Secrets. The database's password comes from a Kubernetes Secret that the chart names. It's never in `app.ts`, the chart's values, or a log.
- [x] CI builds every image, and checks the chart that `colada build` writes.
- [ ] The gateway, with `schema.yaml`, GraphQL, relationships, and nested rows. A row related to another works, and lists of them are left.
- [ ] The gateway's image and chart. Its chart takes over `schema.yaml`, which the connector's chart holds until then.
- [ ] positions-app's reads run on colada. Its subscription, with nested limits, trades, and requests, is the test that colada matches tycostream.
- [x] The gateway's tests check what a client gets, and not the log. One of them sometimes failed, because it read the log too early.
- [x] A filter with a part missing is refused, since GraphQL would drop that part and match more rows than the client meant. A filter's variables need a type that ends in `!`, or a default.
- [ ] Go through tycostream's tests, about 350 of them, and check that a test here covers each thing colada also does.
- [ ] Enums and relationships in `views.ts`, which positions-app's reads need.
- [x] An app with only reads, whose chart has no worker and needs no Restate.
- [ ] A test that deploys the hello example. It builds the images, installs the chart with Helm, and calls the app through the cluster, so CI starts a small cluster for it. It replaces `examples/hello/test/hello.test.ts`.
- [ ] Database schemas. The app says which schema each view it reads is in, and which one colada creates its own views in. They can be the same. For now a view is found by its name alone, wherever the login looks first, and a view's own schema is ignored.
- [ ] A view for each distinct subscription. The connector creates it, clients with the same request share it, and it's dropped when the last one leaves. colada then needs one schema in the streaming database where it can create views, so the README can't say that it creates nothing. To settle first:
  - Who drops the views if the connector dies, and how two copies of the connector share one.
  - Whether a subscription to a whole view needs a second view over it, and whether one that only filters does.
  - The client's values are written into a view's SQL, since a view takes no parameters, so they can't reach the logs that way.
- [ ] Decide what pnpm does with the instructions for AI tools that tsdown ships. It asks about them at every install, and nothing here needs them.
- [ ] A short README that takes someone from nothing to a running app, using the example with only reads.
- [ ] The first release. Polish the repo and drop the commits before the rebuild, c55591a, along with the `prototype` tag. Every commit after it stays, which is why merges into main are fast-forward. Then CI publishes the images and packages, and tycostream gets its last release.

## Phase 1: Developer experience

Everything it takes to build a whole app on colada, from mutations to the docs. The app deploys and runs in the test environment. It isn't ready for production until phase 2.

### App code that reads and writes

- [ ] Query and subscribe from app code. A small app streams a view. The filters need types of our own, since Drizzle's refuse some that work.
- [ ] A core that the SDK and the gateway share: the views, turning a filter, sort, or limit into SQL, and calling the connector. It moves out of the gateway, which keeps GraphQL and nesting. The gateway's SQL code uses GraphQL's error, takes its filter types from the GraphQL side, and takes the gateway's own sources, with their API names, so all three have to change first. To settle first: whether the two share one type for a view, and whether the gateway reads `schema.yaml` or the app's built `views.ts`.
- [ ] Mutations come back to `app.ts`, with the port their worker listens on. The build then refuses one without the other, and an app that drops its mutations loses its old worker's files, which stay in the build folder today.
- [ ] Mutations that write to Postgres. They're short and run to the end, with `step`, `push`, `after`, and queues, and the state lives in the row. No state machines or events for now.
- [ ] Map the core's terms onto Restate and Temporal. Restate is the only engine for now, but the core shouldn't rule out Temporal.
- [ ] Reading your own writes, without real-time recency. The Materialize adapter turns it on for every connection, which is slow, since it waits for every change Postgres has pending. A change took about 400 ms to show up in Materialize with it, against about 100 ms through a subscription, in tests that also tried the tick at 1 s, 250 ms, and 50 ms. RisingWave has nothing like it (unconfirmed). The other way is a subscription to the one row just written, which has to answer what happens if it misses. Also worth checking whether Materialize could act as a synchronous standby, so a commit with Postgres's `remote_apply` waits until Materialize has it, though a standby that's down stops the primary's commits.
- [ ] Mutations through the gateway.
- [ ] Work started by a view, through Kafka and Restate. positions-app's `limit_breaches` view lists positions over their limit, and each new row starts a handler that records an alert to acknowledge. It tests durable work started once per row, through restarts.
- [ ] Scheduled work. positions-app saves positions and prices at a cutoff, and positions gain day P&L. It tests work that runs exactly once, even if a pod dies at the cutoff.
- [ ] A setting for how long Restate keeps its journal, which is 30 days in the adapter's queue.
- [ ] positions-app's whole trade runs on colada, in the test environment. It splits into handlers, gateway, views, and `enums.ts`, and gets simpler.

### The SDK's shape, and its docs

- [x] Views the database already has, written in TypeScript, from which `colada build` writes `schema.yaml`.
- [ ] The rest of what a view can be in TypeScript: tables, materialized views, and columns that hold a list. The build refuses a list today.
- [ ] Two foreign keys between the same two views, such as a buyer and a seller, and one from a view to itself. Both are refused today, because each relationship takes the other view's name.
- [ ] Views that an app defines itself, made at deploy and private unless clients are given them. To settle first:
  - How a view says its key when it groups rows, or when its key is two columns. A key is one column today.
  - How a view that an app defines gets its relationships, since Drizzle only takes them on a view the database already has.
  - How a view changes while the old version of the app is still reading it.
- [ ] Drizzle tables and views generated from the databases. For now the app writes them by hand.
- [ ] Make clear what the SDK exposes and how it works.
- [ ] Cut the levels of indirection, and hide Drizzle from app code.
- [ ] Defaults and shortcuts, as a layer on the explicit API.
- [ ] A typed client.
- [ ] Show a mutation's reason in the UI. The gateway reports "Upstream HTTP Error" and keeps the reason deeper in the response.
- [ ] Maybe a state machine on a status column, as a layer on the core.
- [ ] Maybe keep generated files in one folder, such as positions-app's `backend/generated/`.
- [ ] The full docs, with an example for each thing the SDK does. They come last, once the API has settled. CI runs the examples.

## Phase 2: Hardening

What it takes to run colada in production, and what happens when something goes wrong. It starts once the SDK has its shape and the whole thing runs.

### Errors

- [ ] Every way that a build, a request, or a service can fail, thought through and written down. Each gets a named code that clients, logs, and docs share. GraphQL already has a place for one, `extensions.code`.
- [ ] The failures we know of:
  - A filter has a value the database can't read, such as text for a number or a broken regular expression. The client gets "Unexpected error.", and the logs quote the value.
  - The app declares a view the database doesn't have, or one with other columns. Nothing notices until a client asks for it.
  - The app declares a view twice, gives two views one name, or names a view's schema. The build keeps only part of what the app said, without a word.
  - A name isn't one that GraphQL allows, it's also a type the gateway makes, such as `trades_update`, or a column has the name of a related source. The gateway stops when it starts, and the reason isn't always clear. An enum called `uuid` beside a `uuid` column isn't noticed at all. `buildSchema` and `assertValidSchema`, which GraphQL already has, name most of the clashes clearly.
  - A client writes a large or a very exact number in a query, and not in a variable as text. GraphQL rounds it, so `9007199254740993` finds the row with `9007199254740992`.
  - The app declares a view with its own SQL, which TypeScript refuses and the build doesn't. Its computed columns are left out.
  - A client asks for related rows more than about 12 deep. The names in the SQL grow with each level, and Materialize refuses one over 255 bytes.
  - The same mistake in a filter has a different error code in a query and in a subscription, and a query's names one of our services.

### Proof

- [ ] First, find out how established open source infrastructure projects test themselves, and copy what fits. Read the test suites and CI of Linkerd and Drizzle, and of what colada runs on, such as Materialize, Restate, and Hive Gateway. For each one: what kinds of test it has, how it tests failures, whether it uses fuzzing, models, or a service such as Antithesis, and what it runs on every change or only before a release. The rest of this part depends on the answer.
- [ ] Fuzzing, starting with filters and the values in them.
- [ ] Models in Quint or TLA+ of the parts where order matters, such as a subscription's changes, shared views, and reconnecting.
- [ ] A load test against a real Materialize, which also shows what each subscription costs. Include a query with related rows and a limit, which reads every column of its source, selected or not.
- [ ] Test what we've only assumed: a client too slow to keep up, many subscriptions at once, and a database login that can only read certain views.
- [ ] Test that no log ever holds a client's values.

### Running it

- [ ] Health checks for the connector and the gateway. Hive Gateway already answers `/healthcheck` and `/readiness`, so the gateway's chart only has to use them. The tests that start a service then wait for its health check, and not for its first log line.
- [ ] Logging, looked at as a whole: what each service says, how one request is followed through all of them, and tests that a failure's reason is logged. Nothing tests the gateway's log today.
- [ ] Metrics and traces.
- [ ] A client that reconnects carries on from its last position, or gets a clear error if that's too old.
- [ ] A limit on the size of a subscription's first batch, which is held in memory whole.
- [ ] More than one copy of each service, and upgrades while subscriptions are open.
- [ ] A guide to an environment that looks like a firm's, which colada only binds to.

### Access

- [ ] Logins, and each user seeing only their own rows. positions-app gets two seed books, and users with a role (trader, approver, or viewer) and their books. Trades record their book, who requested them, and who answered. It tests subscriptions that send each user only their books' rows, a guard that reads the caller so nobody approves their own trade, and a record of who did what.
- [ ] Permissions on columns.
- [ ] Only the gateway and the app's own services can reach the connector, since it runs any SQL its login allows.
- [ ] Encrypted connections to the database.
- [ ] Encrypted traffic between services, and rules for which may call which, from a service mesh. Linkerd is the first to try. colada doesn't install one or need one.

## Later

- Orders filled by an outside venue, in positions-app. Limit orders pass the same limit check and go to a stand-in venue over Kafka. Fills come back in parts as trades with an order id, and cancel stops the remainder. It tests a parent with children, a lifecycle driven from outside, a fill delivered twice booking once, and a cancel racing a fill. There's no matching engine, since matching is the venue's job.
- Commit a mutation's write and the work it schedules together, through an outbox table in the app's Postgres. colada would create that table, and it creates nothing in Postgres today, so it needs a decision first.
- Keep a client's subscriptions at one timestamp. A timestamp would be released on a connection only once every subscription on it has passed it, so the slowest one sets the pace. Different clients still see each timestamp at their own pace.
- Let an app define its own materialized views. A Job at deploy time would build them in a copy of the schema and cluster, wait until they catch up, then swap them in, as Materialize's blue/green deploys do with dbt. Read mz-deploy first.
- The connector says which views it has, and whether each one can be queried, streamed, or both. The gateway asks it, in place of reading the views from `schema.yaml`. It fits the first database that can be queried but not streamed, such as Postgres.
- Other databases, such as RisingWave and Feldera. Neither has been tried with this design.
- Not tested by positions-app yet: changes after booking, such as cancelling, amending, or back-dating a trade, stale prices, business calendars and settlement dates, reconciliation against an outside statement, market data volume, and rebuilding a view after its SQL changes.
