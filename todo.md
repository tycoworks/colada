# To do

## Design

- Settle the core's surface. The core exposes machines and has no Workflow type, since a workflow is the SDK's own construction.
- Map the terms across Restate, Temporal, and XState. Restate is the only engine for now, but the core shouldn't rule out Temporal.
- Decide how general events and handlers work, for durable work that isn't a row's status changing, such as changing an instrument's limit or calling another system.
- Decide how the database reaches a machine.
- Write the workflow without `Partial`. Every status is listed, the initial state is named, and finals are marked, as XState does.

## SDK

- Make clear what the SDK exposes and how it works.
- Cut the levels of indirection. Exposing Drizzle tables and `PgColumn` to app code stays.
- Add events, with `on`, `set`, and `event()`. Approve, reject, and amend become mutations of their own, and `update()` goes.
- Show an event's reason in the UI. The gateway reports "Upstream HTTP Error" and keeps the reason deeper in the response.

## Folders

- Reorganise colada into three layers, with connectors/ gone.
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

- Remove `colada serve`. The functions should run on a platform, such as Restate's operator, maybe on Knative, and the app should come up through a Helm chart, then an operator.
- Decide where the functions run, without colada building its own function host. `colada serve` is one today, an image that loads server.ts when it starts. Restate runs no code itself, so each app runs Restate's endpoint in its own process. One way is an entry file in the app that calls a serve function, built into a plain Node image for Restate's operator. Check how Knative Functions and Rails build an app's image first.

## Drizzle

- Decide on code generation. Either drop `colada pull` and have the app run `drizzle-kit pull` for Postgres, with views written by hand, or keep `colada pull`.

## Later

- Scheduled events.
- Take GraphQL out of tycostream, so it's a thin connector over another protocol, such as OpenAPI, AsyncAPI, or gRPC, and the gateway serves it as GraphQL. Hive Router, the Rust one, joins only GraphQL sources, so OpenAPI and gRPC would go through Hive Gateway and Mesh. Whether Mesh turns OpenAPI 3.2's streams into subscriptions is untested.
- Squash the history and polish the repo before it goes public.
