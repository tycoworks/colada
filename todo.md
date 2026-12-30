# To do

The one list of what's left to build. Each phase is a release that people can use, and one is finished before the next begins. Each piece arrives with its tests, logs, and metrics, and CI runs the tests from then on. Before building any of it, check what the libraries we use already do, and add only what's missing.

## Phase 1: Replace tycostream

Done.

## Phase 2: Move positions-app's backend over

Everything positions-app's backend does today runs on colada, from booking a trade to approving it. It's deployed in the test environment.

It comes before the gateway's new API, since both need the same views, tables, and filters. positions-app's page doesn't change until then. The order:

1. `view` and `table`, and reading rows by key and by filter.
2. Mutations that take arguments, and insert and update rows in Postgres.
3. Reading what the app has just written.
4. Queues and timers.
5. positions-app's backend moves over.

- [ ] A `table` of colada's own, which is a view that an app can also write to. The columns of both come from `@tycoworks/colada`, so app code never imports Drizzle. It imports them from Drizzle today, and hovering over a view shows about 30 lines of Drizzle's types.
- [ ] Filters, sorts, and limits when app code queries a view, which gives every row today. The filters need types of our own, since Drizzle's refuse some that work. App code gets a few simple calls, which get a row, list rows, and insert, update, and delete them. Joins and harder queries go in views.
- [ ] A core that the SDK and the gateway share: the views, and turning a filter, sort, or limit into SQL. It moves out of the gateway, which keeps its API. The gateway's checks on names move too, so the build makes them. To settle first: whether the two share one type for a view, and whether the gateway reads `schema.yaml` or the app's built `views.ts`.
- [ ] Before the next release, `@tycoworks/colada-sdk` and `@tycoworks/colada-worker` have to be on npm, and trust this repo's release workflow. npm can only trust a workflow for a package that's already there, so each needs a first version published by hand. By npm's docs, the trust runs out after two days if nothing is published with it. Without this, a release stops halfway, after it has pushed the images and the chart.
- [ ] An app that drops its mutations loses its old worker's files, which stay in the build folder today.
- [ ] `colada build` stops when a package that the app or its worker imports isn't there. Today it only warns, and the worker fails when it starts.
- [ ] An app can use a TypeScript `enum`, and import its own files without `.ts`. `colada build` runs the app's file in Node to read it, and Node refuses both, so it should bundle the app first and read the bundle. positions-app has an `enum`, so this comes before it moves over.
- [ ] The connector writes to its database as well as reading from it, starting with Materialize. A transaction there can only insert, and only into one table, so changing two things together needs Postgres.
- [ ] Postgres is a database the connector can use, beside Materialize, so an app can run on Postgres alone. A subscription runs its query again every second, or as often as the config says, and sends what's different. To settle first: a query that runs again can't start from an earlier time, so a row that comes and goes while the connector is down is lost. Postgres's own log of changes can, but only for tables, and for a few readers. A database that streams may need an interface of its own.
- [ ] An app's config names a primary database, which it writes to, and a replica, which it reads from, or one database for both. App code uses them as one `db`.
- [ ] Mutations that write to Postgres, through the connector. They're short and run to the end, with `step`, `push`, `after`, and queues, and the state lives in the row. No state machines or events for now. To settle first: how a mutation reads and then writes in one transaction, and whether Restate records each database call. Today a mutation that's cut off starts again from the top, which would repeat its writes. A trigger's handler does the same. `ctx` gets a log along with steps, since a replay would print the app's own lines again.
- [ ] Mutations in an app without Restate, which is the only way to call a worker today.
- [ ] A mutation that can never work, such as one that reads a view that isn't there, fails and says why. Restate runs it again and again today, and its caller waits.
- [ ] A read in app code always sees what the app has just written, even if it has to wait, and without real-time recency. Nothing turns it on today. The prototype did, for every connection, which was slow, since it waits for every change Postgres has pending. A change took about 400 ms to show up in Materialize with it, against about 100 ms through a subscription, in tests that also tried the tick at 1 s, 250 ms, and 50 ms. RisingWave has nothing like it (unconfirmed). Two other ways to try. One is for a write to say how far Postgres's log had got when it committed, and for a read to wait until Materialize has read that far, which its source's progress shows, so it waits for the app's own write and no later ones. The other is a subscription to the one row just written, which has to answer what happens if it misses. Also worth checking whether Materialize could act as a synchronous standby, so a commit with Postgres's `remote_apply` waits until Materialize has it, though a standby that's down stops the primary's commits.
- [ ] The build checks the column types of a trigger's view, as it does for a view that clients read, since a list reaches the handler as text today.
- [ ] What's left for a trigger that carries on from an earlier time, as one does today when its worker restarts. Materialize keeps a view's history for as long as it's told to, which is a private preview, and the connector starts from there. To settle:
  - What happens to a batch whose values can't be read. The worker tries it again every second today, until the history runs out, and then runs the trigger's `onResync`, as it does for any changes it missed.
  - How big a batch can be. Its rows go through Restate, so one change to a great many rows could be more than Restate takes. Nobody has checked.
  - How a service notices that the connector has gone. One whose machine vanishes leaves a subscription waiting forever today.
  - What to do about a trigger that's stuck for a long time. The worker's call to Restate gives up after five minutes, which is Node's limit, so it subscribes and asks again, and each time leaves another call waiting in Restate. Once a trigger is stuck for longer than the history goes back, it misses changes, and its `onResync` runs when it's free again.
  - Who turns the history on, and how. It has to go back much further than the time between heartbeats, since that's how often a trigger on a quiet view saves its time.
  - What a trigger does on a view whose rows can never change. Materialize gives the last time there is, so a trigger that saves it hears nothing more, even once the view is replaced by one that does change.
- [ ] Metrics for queues, by the names the app gives them. How many mutations wait in each, how long the oldest has waited, and how many wait for a person or a timer. Only Restate knows what's waiting, so the worker asks it for those, and leaves the rest of its metrics alone.
- [ ] positions-app's whole trade runs on colada, in the test environment. It splits into handlers, gateway, views, and `enums.ts`, and gets simpler.

## Phase 3: Rebuild the gateway, and views that an app defines

Clients read and write an app's data over plain HTTP, and GraphQL goes. positions-app's page moves to it, so all of positions-app runs on colada. An app can also define views of its own, which colada creates and looks after.

- [ ] The gateway serves an app's API over plain HTTP, in place of GraphQL. An app names its queries, subscriptions, and mutations, so clients don't need a language to write their own, and GraphQL has no way for a subscription to carry on from an earlier time. The API is the one PostgREST and Supabase have, so there's little to invent, and Supabase's client may work with it.
  - `GET /positions?status=eq.Booked&order=price.desc&limit=50` gives a view's rows, and `POST /rpc/requestTrade` calls a mutation. Errors have PostgREST's fields.
  - `GET /positions/changes` streams a view's rows and then its changes, as server-sent events, and takes the same filters. Each change has the fields Supabase gives one, `type`, `record`, and `old_record`. A message has every change made at one time, and the time is its id, so a browser that reconnects sends back the last one it got. One whose time is too old gets every row again, and is told so. Supabase's own stream doesn't send the rows first, and its docs have no way to carry on after a lost connection.
  - Clients can read a view whose key is more than one column. The build refuses one today, since the gateway only takes one.
  - Rows are flat, so a join is a view, and positions-app needs one of positions with their limits. Nested lists and relationships go, and so do the failures in phase 5 that come from them.
  - A metric of how far behind each view's subscriptions are. The connector's delay is one number, for whichever subscription is furthest behind, and it can't say which view that is, since it's only given SQL.
  - A mutation can return a `bigint`. Restate writes a mutation's result as JSON, which has no way to hold one, so a mutation that returns a view's rows fails if a column is a `bigint`.
  - To settle first: what serves it in place of Hive Gateway, which also decides which websites can read it, and has a plugin that checks logins. What the gateway's `ui` setting shows, which could come from the OpenAPI description that PostgREST gives at `/`. How a client sends a filter that's too long for an address. How a page opens more than six streams, which is all a browser allows a site without HTTP/2, and HTTP/2 needs TLS.
- [ ] Views that an app defines itself, made at deploy and private unless clients are given them. The app says which schema colada creates them in, and the database login needs permission to create views there. The README can't say after this that colada creates nothing. To settle first:
  - How an app writes one. Drizzle has `.as(sql)` for a view with its own SQL, where a view that's already there has `.existing()`, and colada's `view` means one that's already there.
  - How a view says its key when it groups rows.
  - Its SQL can read anything the login can, including views that colada isn't told about. Nobody can then drop or replace one of those while the app's view reads it, which could surprise the team that owns it.
  - How a view changes while the old version of the app is still reading it.
- [ ] A mutation that fails tells its client why. The gateway reports "Upstream HTTP Error" today, and keeps the reason deeper in the response.
- [ ] Nothing in the code is marked `TODO(new gateway)`. Each of those is there only for the gateway we have now, such as the build's checks on a view's key and on its references.
- [ ] positions-app's reads run on a released colada, in one change that doesn't depend on this repo. It waits for the gateway's new API, so that its page changes once.
- [ ] The README takes someone from nothing to a running app, using the example with only reads. npm shows each package's own README, and none of them has one yet. It says that an app goes into the namespace Helm installs it in, that the secret with the database's password has to be in that namespace too, and that a database in another namespace needs that in its host, such as `materialize.environment`. It says that colada is still changing, and links to the form for reporting a problem. It says that an app's `tsconfig.json` has to leave out the folder that `colada build` writes to, or an editor shows a mistake in a file there. It lists the settings that the database needs, such as strict serializable reads in Materialize, which is the default. It lists what's set at install and not in the app's config, which is where traces go and how much each service logs, and says where Prometheus finds the metrics. It says to turn on tracing in Restate too, since without it each run of a mutation is in a trace of its own. It says that Restate has to let the app's namespace in, since the worker calls Restate to run the triggers.
- [ ] tycostream gets its last release.

## Phase 4: Onboarding and developer experience

What it takes for someone new to build their own app on colada, from the SDK's shape to the docs. It isn't ready for production until phase 5.

### More that app code can do

- [ ] Map the core's terms onto Restate and Temporal. Restate is the only engine for now, but the core shouldn't rule out Temporal. The engine's settings, which are a port it calls and how many days it remembers, are Restate's, so another engine needs settings of its own.
- [ ] Work started by a view. positions-app gets a `limit_breaches` view, which lists positions over their limit, and a trigger on it that records an alert to acknowledge. It tests that no breach is missed or recorded twice, through restarts.
- [ ] A view for each distinct subscription. The connector creates it, clients with the same request share it, and it's dropped when the last one leaves. It uses the same schema and permission as the views that an app defines. Until then each subscription is work of its own for the database, even when many clients ask for the same thing. To settle first:
  - Who drops the views if the connector dies, and how two copies of the connector share one.
  - Whether a subscription to a whole view needs a second view over it, and whether one that only filters does.
  - What a client gets when it joins while another's rows are still loading, with a test for it.
  - The gateway turns its SQL into text in three places, which should be one first.
  - The client's values are written into a view's SQL, since a view takes no parameters, so they can't reach the logs that way.
- [ ] Scheduled work. positions-app saves positions and prices at a cutoff, and positions gain day P&L. It tests work that runs exactly once, even if a pod dies at the cutoff. A schedule is another kind of trigger, declared the same way with a time in place of a view. To settle first is what happens to a run that's late, one that starts before the last has finished, and one at an hour that the clocks skip or repeat.

### The SDK's shape, and its docs

- [ ] The rest of what a view can be in TypeScript: tables, materialized views, and columns that hold a list. The build refuses a list today.
- [ ] Drizzle tables and views generated from the databases. For now the app writes them by hand. Drizzle's own tool reads parts of Postgres's catalog that Materialize doesn't list, so check first whether it works there.
- [ ] Make clear what the SDK exposes and how it works.
- [ ] Cut the levels of indirection.
- [ ] `@tycoworks/colada` exports only what an app needs.
- [ ] The port that Restate calls the worker on is set in the chart, and not in the app's config, as the connector's is.
- [ ] Defaults and shortcuts, as a layer on the explicit API.
- [ ] An app can describe its own API, beside the default one. Each query and subscription is a view, as it is today, or a description of what clients get, such as which columns they can filter by, or whether an update comes with the row as it was before. Those are settings, so the gateway stays the same for every app. Anything that takes code runs in the worker, as a mutation does. Each setting waits until an app needs it.
- [ ] `colada build` works when a link leads to the folder it writes to, as with `/tmp` on a Mac. Today it stops, because it looks for the app from the wrong place.
- [ ] A mistake that `colada build` finds is printed as its message alone. Today it comes with Node's whole stack trace.
- [ ] A setting has the same name at install as in the app's config. The database's host is `database.host` in the config and `connector.database.host` at install today, so whoever installs an app has to know which service each setting belongs to.
- [ ] One command that builds an app and installs it. It takes two today, `colada build` and `helm install`.
- [ ] A typed client. For queries and mutations, standard tools make one from an API's OpenAPI description, so that part may only need docs.
- [ ] A React hook for live data, `const { data, status } = useLiveQuery("positions")`, with the same name and results as Neon's, so a UI built for one is easy to move to the other. `data` is the rows as they are now, so a component never handles changes. A small client underneath applies the changes and reconnects, and works without React, for a grid that takes changes itself. Before building it, check whether Neon has documented its protocol, since its own packages are open source and take another server's address.
- [ ] After a write, a UI can show the change at once, and swap it for the real row when its live data catches up. Every mutation returns the time to wait for, worked out the same way as a read that waits for the app's own write. A stream's heartbeat shows that time has passed, even if the write changed nothing in that view.
- [ ] Maybe a state machine on a status column, as a layer on the core.
- [ ] Maybe keep generated files in one folder, such as positions-app's `backend/generated/`.
- [ ] The full docs, with an example for each thing the SDK does. They come last, once the API has settled. CI runs the examples.

## Phase 5: Hardening

What it takes to run colada in production, and what happens when something goes wrong. It starts once the SDK has its shape and the whole thing runs.

### Errors

- [ ] Every way that a build, a request, or a service can fail, thought through and written down. Each gets a named code that clients, logs, and docs share.
- [ ] The failures we know of:
  - A filter has a value the database can't read, such as text for a number or a broken regular expression. The client gets "Unexpected error.", and the logs quote the value.
  - The app declares a view the database doesn't have, or one with other columns. Nothing notices until a client asks for it.
  - The app gives one column two references. The build keeps only one of them, without a word.
  - A name isn't one that GraphQL allows, it's also a type the gateway makes, such as `trades_update`, a column has the name of a related source, or a list has the name of an update's own field, such as `data`. The gateway stops when it starts, and the reason isn't always clear. An enum called `uuid` beside a `uuid` column isn't noticed at all. `buildSchema` and `assertValidSchema`, which GraphQL already has, name most of the clashes clearly.
  - A client writes a large or a very exact number in a query, and not in a variable as text. GraphQL rounds it, so `9007199254740993` finds the row with `9007199254740992`.
  - A view in the database is called `__rows`, which is also the gateway's name for a request's own rows. Reading it with a list fails.
  - A `float4` or `float8` key is NaN. GraphQL has no number for it, so a subscription with that row fails.
  - A client asks for related rows more than about 12 deep. The names in the SQL grow with each level, and Materialize refuses one over 255 bytes.
  - The same mistake in a filter has a different error code in a query and in a subscription, and a query's names one of our services.
  - A `json` or `jsonb` column holds a large or a very exact number. The connector rounds it, and so does the gateway, which reads each row again.
  - Two rows of a view have the same key. A subscription fails, and a query returns both without a word.

### Proof

- [ ] First, find out how established open source infrastructure projects test themselves, and copy what fits. Read the test suites and CI of Linkerd and Drizzle, and of what colada runs on, such as Materialize, Restate, and Hive Gateway. For each one: what kinds of test it has, how it tests failures, whether it uses fuzzing, models, or a service such as Antithesis, and what it runs on every change or only before a release. The rest of this part depends on the answer.
- [ ] A crash test, which stops the worker, the connector, and Restate while a trigger's view changes, with two workers at once, and in the middle of a deploy. The tool comes from the item above. What has to be true:
  - The trigger misses no change, and gets them in order.
  - A batch only runs twice if something stopped while it was running.
  - If the database's history doesn't go back far enough, `onResync` gets the rows as they are now.
  - While a view is quiet, the time its trigger carries on from still moves forward.
- [ ] Fuzzing, starting with filters and the values in them.
- [ ] Models in Quint or TLA+ of the parts where order matters, such as a subscription's changes, shared views, and reconnecting.
- [ ] A load test against a real Materialize, which also shows what each subscription costs. Include a query with related rows and a limit, which reads every column of its source, selected or not.
- [ ] Test what we've only assumed: a client too slow to keep up, many subscriptions at once, a database login that can only read certain views, and the connector's metrics for its limits, waiting queries, and lost connections.
- [ ] Test that no log or trace ever holds a client's values, at any level. The gateway logs each request's path and the name its client gives it, and a client can put anything in either. Its traces hold more: the text of each query, with any value written into it, the whole address of a request made with GET, variables included, any value that an error quotes, and headers such as the one with the client's IP address.

### Running it

- [ ] A trigger whose handler has a mistake carries on once the fix is deployed, and nobody has to use Restate's own tools. By its docs, Restate tries a call 70 times and then waits for someone to resume it, and it runs one that has already started on the version it started on, so a deploy doesn't help. The changes after it wait. Mutations have the same limit, but hold up nothing else. Neither has been tried.
- [ ] Prometheus sees the first failure of each mutation and trigger. The count isn't there until then, so an alert on it going up misses the first one.
- [ ] A setting to trace only some requests. All of them are traced today.
- [ ] A limit on the size of a subscription's first batch, which is held in memory whole.
- [ ] A time limit on a query. One that never finishes holds its connection until its client leaves. The gRPC library has a limit for each call, but check that Materialize stops the work too.
- [ ] The connector checks the database's settings when it starts, and stops with an error that names any that are wrong. In Materialize, reads have to be strict serializable, or a trigger that missed changes could get rows from before the time it carries on from, and lose what changed in between. The history has to go back much further than the time between heartbeats. Once mutations write to Postgres and read their own writes from Materialize, it also checks that Postgres replicates to Materialize, and that real-time recency is on if those reads rely on it.
- [ ] More than one copy of each service, and upgrades while subscriptions are open.
- [ ] Two new workers that start a new trigger at the same moment agree on when it starts from. Each one goes by its own "now" today, so a change between the two can be skipped.
- [ ] Migrations, which is a way to change a trigger, or the view it follows, without missing anything. A trigger can miss changes today when either one changes, and its `onResync` doesn't run. Restate keeps what a trigger has saved from one version of an app to the next, and leaves it to the app to handle a change. Materialize builds the new views beside the old ones, and then swaps them. What goes wrong today:
  - A deploy points a trigger at another view, or changes its columns. The two versions run side by side for a while and share the time the trigger has saved, and Restate runs each batch on the newest version. So a batch can reach the wrong version's code, or be skipped.
  - A trigger is removed, and added back later. The changes made in between can be skipped.
  - A view is replaced in the database. Its trigger carries on from the time it had saved, so rows that only the new view has are never sent. Materialize can also replace a materialized view in place and pass on the difference, so check whether a trigger gets that.
  - Data changes shape while calls that hold it are waiting. The build could warn about a change that isn't safe.
- [ ] An old version of the worker that's still finishing its calls works with everything that's new around it. Restate's operator keeps one running until it's done, which could take days once there are timers. To settle first:
  - It has the connector's old address, so changing the connector's port at install cuts it off.
  - A new connector has to understand its calls. buf, which writes the contract's code, can also check that a change to the contract doesn't break them.
- [ ] A service that's told to stop while its code is still loading ignores it, so Kubernetes waits 30 seconds and ends it. A small init process in each image, such as tini, would cover that.
- [ ] A service with thousands of traces to send, and nowhere to send them, takes about 40 seconds to stop, so Kubernetes ends it first. A shorter limit on sending them would cover that.
- [ ] A connection to the connector that never sends anything keeps it from stopping, until Kubernetes ends it.
- [ ] Decide whether colada needs a Kubernetes operator of its own. Kubernetes, Helm, and Restate's operator do everything so far. It would take a job that has to carry on after an install, such as cleaning up views that a stopped connector left behind, or an upgrade whose steps Helm can't put in order.
- [ ] A guide to an environment that looks like a firm's, which colada only binds to.

### Access

- [ ] Which websites can read the gateway. Hive Gateway allows any of them by default, so a page open in someone's browser can read whatever that browser can reach.
- [ ] Logins, and each user seeing only their own rows. Hive Gateway has a plugin that checks login tokens. Nothing found so far limits the rows, so the gateway may have to filter every view. positions-app gets two seed books, and users with a role (trader, approver, or viewer) and their books. Trades record their book, who requested them, and who answered. It tests subscriptions that send each user only their books' rows, a guard that reads the caller so nobody approves their own trade, and a record of who did what.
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
- Other databases, such as RisingWave and Feldera. Neither has been tried with this design. RisingWave only subscribes to a table or a materialized view, through an object made for it, and not to a SELECT. A trigger on a view fits that, and so does a stream of one, but a client's filters don't. It also sends nothing while a view is quiet, so its adapter would have to work out the time.
- Consider Bun or Deno in place of Node. In a trial on a Mac, all three services ran on Bun 1.5.0 with no change to their code, at very roughly 1.5 times the queries per second. To settle first:
  - Two open Bun bugs touch what the services do. One crashes an HTTP server that runs for a long time (oven-sh/bun #46993), and one leaves idle connections open when a server stops (oven-sh/bun #49375).
  - The gRPC library between the gateway and the connector doesn't say it supports either. Restate's and Hive Gateway's libraries say they support Bun.
  - Linux, tracing, and long runs weren't tried.
  - Deno's makers have said they'll stop developing its runtime.
- Not tested by positions-app yet: changes after booking, such as cancelling, amending, or back-dating a trade, stale prices, business calendars and settlement dates, reconciliation against an outside statement, market data volume, and rebuilding a view after its SQL changes.
