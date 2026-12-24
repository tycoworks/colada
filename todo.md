# To do

## Design

- Build the core on Convex's model. Mutations run to the end, with `step`, `push`, `after`, and queues, and the state lives in the row. No state machines or events for now.
- Map the core's terms onto Restate and Temporal. Restate is the only engine for now, but the core shouldn't rule out Temporal.
- Read your own writes without real-time recency. The Materialize adapter turns it on for every connection, which is slow, since it waits for every change Postgres has pending. A change took about 400 ms to show up in Materialize with it, against about 100 ms through a subscription, in tests that also tried the tick at 1 s, 250 ms, and 50 ms. RisingWave has nothing like it (unconfirmed). The other way is a subscription to the one row just written, which has to answer the 15 Dec question of what happens if it misses. Also worth checking whether Materialize could act as a synchronous standby, so a commit with Postgres's `remote_apply` waits until Materialize has it, though a standby that's down stops the primary's commits.

## SDK

- Make clear what the SDK exposes and how it works.
- Cut the levels of indirection. Exposing Drizzle tables and `PgColumn` to app code stays.
- Maybe a state machine on a status column, as a layer on the core.
- Show a mutation's reason in the UI. The gateway reports "Upstream HTTP Error" and keeps the reason deeper in the response.

## Folders

- Reorganise positions-app, which splits into handlers, gateway, views, and enums.ts, and make it simpler.
- Maybe keep generated files in one folder, such as positions-app's `backend/generated/`.

## positions-app scope

The least positions-app needs, to test what a platform for financial markets needs, from the TraderX review on 23 Dec.

- **A. Books, users, and roles.** Two seed books, and users with a role (trader, approver, or viewer) and their books. Trades record their book, who requested them, and who answered. It tests subscriptions that send each user only their books' rows, a guard that reads the caller so nobody approves their own trade, and a record of who did what. It reverses the v4 plan's "Logins and permissions are out".
- **B. Orders filled by an outside venue.** Limit orders pass the same limit check and go to a stand-in venue over Kafka. Fills come back in parts as trades with an order id, and cancel stops the remainder. It tests a parent with children, a lifecycle driven from outside, a fill delivered twice booking once, and a cancel racing a fill. There's no matching engine, since matching is the venue's job.
- **C. Work started by a view.** A `limit_breaches` view lists positions over their limit, and each new row starts a handler that records an alert to acknowledge. It tests durable work started by streaming data, once per row, through restarts.
- **D. End of day.** A scheduled handler saves positions and prices at a cutoff, and positions gain day P&L. It tests scheduled work that runs exactly once, even if a pod dies at the cutoff.
- Left out, since each tests nothing new: a matching engine, account screens, reference data over REST, market orders, force-fill, all-account totals, FDC3, and CDM.

### Not tested by either app yet

- Changes after booking, such as cancelling, amending, or back-dating a trade.
- Stale prices.
- Business calendars and settlement dates.
- Reconciliation against an outside statement.
- Permissions on columns.
- Market data volume.
- Rebuilding a view after its SQL changes.

## Running

- Assemble the app as a Helm chart of tycostream, the gateway, and the worker, over the user's own Postgres, Materialize, and Restate.
- Make positions-app's environment look like a firm's, which colada only binds to. Materialize's views become a dbt project with dbt-materialize, which a Job runs, and Postgres's tables come from a migration tool, still to pick. A guide shows how to set it up and run it. It comes after the switch, which settles the tables and views the trade needs.

## Tests

- Test `colada build` through what an app uses, not its internals. `test/hello.test.ts` runs `dist/cli/index.mjs` and the bundle it writes. The test that replaces it runs the `colada` command from the hello example, made a workspace package, then builds the image, installs the chart with Helm, and checks the pod's log says hello. It needs a cluster, so CI would need one too.

## Later

- Scheduled events.
- Commit a mutation's write and the work it schedules together, through an outbox table in the app's Postgres, as DBOS keeps its state in your database. It breaks the rule that colada never creates anything in your databases, so it needs a decision first.
- Keep a client's subscriptions at one timestamp. tycostream would release a timestamp on a connection only once every subscription on it has passed it, so the slowest one sets the pace. Different clients still see each timestamp at their own pace.
- Make the Restate adapter's journal retention a setting. It's 30 days, in its queue.
- Let an app define its own materialized views. A Job at deploy time would build them in a copy of the schema and cluster, wait until they catch up, then swap them in, as Materialize's blue/green deploys do with dbt. Read mz-deploy first.
- Generate the Drizzle tables and views from the databases. For now the app writes them by hand.
- Let tycostream serve a name as only a query or only a subscription, so `app()` can list them apart. Today each name in `api` gets both. It starts as an issue in tycostream.
- Take GraphQL out of tycostream, so it's a thin connector over another protocol, such as OpenAPI, AsyncAPI, or gRPC, and the gateway serves it as GraphQL. Hive Router, the Rust one, joins only GraphQL sources, so OpenAPI and gRPC would go through Hive Gateway and Mesh. Whether Mesh turns OpenAPI 3.2's streams into subscriptions is untested.
- Polish the repo before it goes public, and drop the commits before the rebuild, c55591a, along with the `prototype` tag. Every commit after it stays, which is why merges into main are fast-forward.
