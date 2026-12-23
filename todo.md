# To do

## Design

- Build the core on Convex's model. Mutations run to the end, with `step`, `push`, `after`, and queues, and the state lives in the row. No state machines or events for now.
- Map the core's terms onto Restate and Temporal. Restate is the only engine for now, but the core shouldn't rule out Temporal.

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

- Run the app's mutations in a worker the app never sees. `colada build` writes main.ts, which calls `start(app)` from `@tycoworks/colada/worker`, and the image runs it. positions-app's server.ts becomes app.ts, and colada's `serve` and `Engine.serve` become `start` and `Engine.run`.
- Assemble the app as a Helm chart of tycostream, the gateway, and the worker, over the user's own Postgres, Materialize, and Restate.

## Later

- Scheduled events.
- Let an app define its own materialized views. A Job at deploy time would build them in a copy of the schema and cluster, wait until they catch up, then swap them in, as Materialize's blue/green deploys do with dbt. Read mz-deploy first.
- Generate the Drizzle tables and views from the databases. For now the app writes them by hand.
- Take GraphQL out of tycostream, so it's a thin connector over another protocol, such as OpenAPI, AsyncAPI, or gRPC, and the gateway serves it as GraphQL. Hive Router, the Rust one, joins only GraphQL sources, so OpenAPI and gRPC would go through Hive Gateway and Mesh. Whether Mesh turns OpenAPI 3.2's streams into subscriptions is untested.
- Squash the history and polish the repo before it goes public.
