# To do

The one list of what's left to build. Each phase is a release that people can use, and one is finished before the next begins. Each piece arrives with its tests, logs, and metrics, and CI runs the tests from then on. Before building any of it, check what the libraries we use already do, and add only what's missing.

## Phase 1: Replace tycostream

Done.

## Phase 2: Move positions-app's backend over

Everything positions-app's backend does today runs on colada, from booking a trade to approving it. It's deployed in the test environment.

It comes before the gateway's new API, since both need the same views and tables. positions-app's page doesn't change until then. The order:

1. An app describes its views with Drizzle, reads them with Drizzle's own queries, and can have a trigger follow only some of a view's rows.
2. Tables, and functions that take arguments, and insert and update rows in Postgres.
3. Reading what the app has just written.
4. Queues and timers.
5. positions-app's backend moves over.

- [x] App code reads with Drizzle's own queries, where it could only get every row of a view.
- [x] An app describes its views with Drizzle's own `pgView`, in place of colada's `view` and `schema`, which also gave a join's rows the wrong type. `colada build` refuses a view that has no key, if a trigger or a client follows it.
- [x] A trigger can follow only some of a view's rows, with a `where` that's written as in Drizzle's own. A join or a total goes in a view of its own, which has a key.
- [ ] A deploy that adds a trigger doesn't lose the first changes to its view. Until Restate knows about the new worker, it gives the new trigger's batches to the old one, which doesn't have that trigger and drops them. The new worker is told they're finished, so `onResync` doesn't run either. It happened in a trial, and the trigger's delay said 0.
- [ ] App code can read a secret or an environment variable that's set at install, such as the key to another company's API. Today the chart gives the worker only colada's own settings.
- [ ] A promise in app code that fails with nothing awaiting it is logged, and doesn't stop the worker. Today it stops the worker and everything running there, and Restate then runs the same call again, which stops the next one.
- [ ] A query ends when its handler times out. Today it keeps its connection and each new try takes another, so one stuck query can use up `maxQueries`, and then every other query fails.
- [ ] A column whose type isn't the database's is reported by name. Today an `integer()` column on a `bigint`, which is what `count` gives, reaches a handler as text, so 100 plus 1 makes 1001.
- [ ] A function can return a `bigint`. Restate writes a function's result as JSON, which has no way to hold one, so a function that returns a view's rows fails if a column is a `bigint`. It fails at the end, and Restate then runs all of it again, which would repeat its writes.
- [ ] `colada build` finishes even if a file in the app leaves a timer or a connection open. Today it writes its files and never exits.
- [ ] An app describes the tables it writes to with Drizzle's own `pgTable`, and a trigger or a client can follow one as they follow a view. A table's key can be on one column or in the table's `primaryKey()`. An app can use the Drizzle schema it already has, with its foreign keys and `serial` columns. One type covers a view or a table, probably called `Source`.
- [ ] Every value reaches app code in the form that its type says. Today NaN and infinity in a number arrive as text, and so does a `bytea`, an infinite `timestamp` arrives as a date that isn't valid, and a `timestamp` read as text has a `T` where Postgres has a space. The connector and the worker each decide how a value is written, and no test joins the two.
- [ ] Before the next release, `@tycoworks/colada-sdk` and `@tycoworks/colada-worker` have to be on npm, and trust this repo's release workflow. npm can only trust a workflow for a package that's already there, so each needs a first version published by hand. By npm's docs, the trust runs out after two days if nothing is published with it. Without this, a release stops halfway, after it has pushed the images and the chart.
- [ ] `colada build` stops when a package that the app or its worker imports isn't there. Today it only warns, and the worker fails when it starts.
- [ ] A mistake that `colada build` finds is printed as its message alone. Today it comes with Node's whole stack trace.
- [x] An app describes an enum with Drizzle's own `pgEnum`, from an object with `as const`. Node can't run a TypeScript `enum`, so positions-app's becomes one of these when it moves over.
- [x] A function takes arguments, each written as one of Drizzle's own columns. A call whose arguments don't fit is refused, and isn't tried again.
- [x] A function can be private, so clients can't call it. Nothing else can run one until there are queues and timers.
- [ ] `colada build` finds an app's functions and triggers by itself, so `app()` doesn't list them. It reads every file in the folder that holds `app.ts`, apart from tests and configs, and names each one by its export. It stops if one is written and not exported, or if two have the same name, and says which file and line each is on. It prints what it found. Today one that's left out of the lists never runs, and nothing says so. Queries and subscriptions stay listed until the new gateway. The docs say to give the app a folder of its own, since the build runs every file in it.
- [ ] The connector writes to its database as well as reading from it, starting with Materialize. A transaction there can only insert, and only into one table, so changing two things together needs Postgres.
- [ ] Postgres is a database the connector can use, beside Materialize, for queries and writes.
- [ ] An app's config names a primary database, which it writes to, and a replica, which it reads from, or one database for both. App code uses them as one `db`.
- [ ] The config says which database and which engine it has. `materialize()` and `restate()` only give back the settings they're given, so nothing can tell which one was chosen once Postgres is a choice too.
- [ ] Functions that write to Postgres, through the connector. They're short and run to the end, with `step`, `push`, `after`, and queues, and the state lives in the row. No state machines or events for now. To settle first: how a function reads and then writes in one transaction, and whether Restate records each database call. Today a function that's cut off starts again from the top, which would repeat its writes. A trigger's handler does the same. `ctx` gets a log along with steps, since a replay would print the app's own lines again.
- [ ] A function can make several writes that commit together, such as cancelling a trade and booking its replacement, or a change and the record of who made it. If one of them can't go through, none do. The Drizzle driver that app code uses has no call for this, though some of its others have one called `batch`.
- [ ] A function that can never work, such as one that reads a view that isn't there, fails and says why. Restate runs it again and again today, and its caller waits. App code can't say so itself either, such as to turn a request down, since anything it throws is tried again.
- [ ] A read in app code always sees what the app has just written, even if it has to wait, and without real-time recency. Nothing turns it on today. The prototype did, for every connection, which was slow, since it waits for every change Postgres has pending. A change took about 400 ms to show up in Materialize with it, against about 100 ms through a subscription, in tests that also tried the tick at 1 s, 250 ms, and 50 ms. RisingWave has nothing like it (unconfirmed). Two other ways to try. One is for a write to say how far Postgres's log had got when it committed, and for a read to wait until Materialize has read that far, which its source's progress shows, so it waits for the app's own write and no later ones. The other is a subscription to the one row just written, which has to answer what happens if it misses. Also worth checking whether Materialize could act as a synchronous standby, so a commit with Postgres's `remote_apply` waits until Materialize has it, though a standby that's down stops the primary's commits.
- [ ] Metrics for queues, by the names the app gives them. How many functions wait in each, how long the oldest has waited, and how many wait for a person or a timer. Only Restate knows what's waiting, so the worker asks it for those, and leaves the rest of its metrics alone.
- [ ] positions-app's whole trade runs on colada, in the test environment. It splits into handlers, gateway, views, and `enums.ts`, and gets simpler.

## Phase 3: The gateway, the SDK's final form, and correctness

Clients read and write an app's data over plain HTTP, and GraphQL goes. positions-app's page moves to it, so all of positions-app runs on colada. Then the SDK gets its final form, and everything is tested until we trust it. Nothing new is added until that's done. The order:

1. The gateway's new API.
2. The SDK's final form.
3. Correctness, which is failures, triggers, and proof.
4. The README.

### The gateway

- [ ] The gateway serves an app's API over plain HTTP, in place of GraphQL. An app names its queries, subscriptions, and functions, so clients don't need a language to write their own, and GraphQL has no way for a subscription to carry on from an earlier time. The API is the one PostgREST and Supabase have, so there's little to invent, and Supabase's client may work with it.
  - `GET /positions?status=eq.Booked&order=price.desc&limit=50` gives a view's rows, and `POST /rpc/requestTrade` calls a function. Errors have PostgREST's fields.
  - `GET /positions/changes` streams a view's rows and then its changes, as server-sent events, and takes the same filters. Each change has the fields Supabase gives one, `type`, `record`, and `old_record`. A message has every change made at one time, and the time is its id, so a browser that reconnects sends back the last one it got. One whose time is too old gets every row again, and is told so. Supabase's own stream doesn't send the rows first, and its docs have no way to carry on after a lost connection.
  - A stream sends a heartbeat while its view is quiet, as often as the gateway's config says. It holds the time the client is up to date with, so one that reconnects doesn't look as if it missed something. The connector can send them already, and the gateway doesn't ask for them yet.
  - Clients can read a view whose key is more than one column. The build refuses one today, since the gateway only takes one.
  - Rows are flat, so a join is a view, and positions-app needs one of positions with their limits. Nested lists and relationships go, and so do the failures below that come from them.
  - A metric of how far behind each view's subscriptions are. The connector's delay is one number, for whichever subscription is furthest behind, and it can't say which view that is, since it's only given SQL.
  - A subscription's filter can use who the user is, and what a table of permissions lets them see, which can change while the stream is open. How that's written gets settled here, and it's built with logins, in phase 5.
  - Someone using a live grid can filter it, sort it, and ask for the newest 500 rows, as they can with GraphQL today. A filter they leave out doesn't apply.
  - A client gets every digit of a `bigint` and a `numeric`, including in a row's key. Today the gateway rounds them after about 15, so two rows can have the same key. A browser rounds numbers in JSON too, so they have to go as text.
  - The API's description says which columns can be null. Today every column but the key can be, even with `.notNull()`. This comes from reading the code.
  - To settle first: whether the gateway asks the worker to run a function, or asks Restate, which an app may not have. What serves the API in place of Hive Gateway, which also decides which websites can read it, and has a plugin that checks logins. What the gateway's `ui` setting shows, which could come from the OpenAPI description that PostgREST gives at `/`. How a client sends a filter that's too long for an address. How a page opens more than six streams, which is all a browser allows a site without HTTP/2, and HTTP/2 needs TLS.
- [ ] The SDK and the gateway share what they both know about views. The gateway's checks on names move there, so the build makes them. To settle first: whether the two share one type for a view, and whether the gateway reads `schema.yaml` or the app's built `views.ts`.
- [ ] A function that fails tells its client why. The gateway reports "Upstream HTTP Error" today, and keeps the reason deeper in the response.
- [ ] Nothing in the code is marked `TODO(new gateway)`. Each of those is there only for the gateway we have now, such as the build's checks on a view's key and on its references.
- [ ] positions-app's reads run on a released colada, in one change that doesn't depend on this repo. It waits for the gateway's new API, so that its page changes once.

### The SDK's final form

How an app is written gets settled here. Later features add to it, and don't change it.

- [ ] The rest of what a view can be in TypeScript: tables, materialized views, and columns that hold a list. The build refuses a list today.
- [ ] An app can describe its own API, beside the default one. Each query and subscription is a view, as it is today, or a description of what clients get, such as which columns they can filter by, or whether an update comes with the row as it was before. Those are settings, so the gateway stays the same for every app. Anything that takes code runs in the worker, as a function does. Each setting waits until an app needs it.
- [ ] What's still to settle about how an app is written:
  - Whether an app lists its views once, each with how clients can read it, or twice as it does today, under `queries` and `subscriptions`. The new API has one address for each view.
  - Where a private function goes, which only a trigger, a queue, or a timer runs. Every function is in `api` today, and that's meant for what clients can reach.
  - What a change looks like. A trigger gets `inserts`, `updates`, and `deletes`, a subscription sends `operation`, `key`, and `data`, and the new API plans `type`, `record`, and `old_record`.
  - One name for each thing. `Database` and `Engine` are settings in the SDK, and something else in the services, and `Triggers` is the settings that triggers share.
  - What to do about an app that's written without `app()`, or a config without `config()`. The build checks its types, but not that it has the right parts.
- [ ] `@tycoworks/colada` exports only what an app needs.
- [ ] Map the core's terms onto Restate and Temporal. Restate is the only engine for now, but the core shouldn't rule out Temporal. The engine's settings, which are a port it calls and how many days it remembers, are Restate's, so another engine needs settings of its own.
- [ ] The port that Restate calls the worker on is set in the chart, and not in the app's config, as the connector's is.
- [ ] A database that asks for no password needs no `passwordSecret`. Today the build refuses an app without one.
- [ ] The SDK's comments say that a trigger subscribes to a view, as the docs do, and not that it follows one. The description of `@tycoworks/colada` on npm matches the README, and `DEVELOPMENT.md` says that the deploy test also calls a function and runs a trigger.
- [ ] A setting has the same name at install as in the app's config. The database's host is `database.host` in the config and `connector.database.host` at install today, so whoever installs an app has to know which service each setting belongs to.

### Failures

- [ ] Every way that a build, a request, or a service can fail, thought through and written down. Each gets a named code that clients, logs, and docs share.
- [ ] The failures we know of. Those that come from GraphQL go with it:
  - A filter has a value the database can't read, such as text for a number or a broken regular expression. The client gets "Unexpected error.", and the logs quote the value.
  - A query or a subscription fails for another reason, such as a database that can't be reached. The client always gets "Unexpected error.", and can't tell whether to try again.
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
  - A trigger's view isn't in the database. The worker subscribes again every second for good, as it does after a lost connection, since it can't tell the two apart.
  - `heartbeatMs` is over 4,294,967,295. The build takes it, and then every subscription fails.

### Triggers

- [ ] What's left for a trigger that carries on from an earlier time, as one does today when its worker restarts. Materialize keeps a view's history for as long as it's told to, which is a private preview, and the connector starts from there. To settle:
  - What happens to a batch whose values can't be read. The worker tries it again every second today, until the history runs out, and then runs the trigger's `onResync`, as it does for any changes it missed.
  - What to do with a batch that's too big for Restate, which took 16 MB in a trial and refused 32 MB. Its trigger gets the same batch again every second, until the history runs out and its `onResync` runs.
  - What a trigger does when Materialize goes quiet while the connection to it is fine, as its docs say happens when a cluster has no replicas. The connector's delay goes up, so an alert can catch it, but a trigger that was up to date still says it's 0 behind.
  - Who turns the history on, and how. It has to go back much further than the time between heartbeats, since that's how often a trigger on a quiet view saves its time.
  - What a trigger does on a view whose rows can never change. Materialize gives the last time there is, so a trigger that saves it hears nothing more, even once the view is replaced by one that does change.
- [ ] The build checks the column types of a trigger's view, as it does for a view that clients read, since a list reaches the handler as text today.
- [ ] A new trigger can start with the rows that are already there, if the app asks for them. Every new one starts from now today. The worker already reads all the rows to run `onResync`, so a new trigger could start the same way. To settle first is how the handler knows that it's getting those rows and not changes, and that it has had them all. They could come as a first batch that says what it is.
- [ ] A trigger whose handler has a mistake carries on once the fix is deployed, and nobody has to use Restate's own tools. By its docs, Restate tries a call 70 times and then waits for someone to resume it, and it runs one that has already started on the version it started on, so a deploy doesn't help. The changes after it wait. Functions have the same limit, but hold up nothing else. Neither has been tried.
- [ ] Two new workers that start a new trigger at the same moment agree on when it starts from. Each one goes by its own "now" today, so a change between the two can be skipped.
- [ ] The connector checks the database's settings when it starts, and stops with an error that names any that are wrong. In Materialize, reads have to be strict serializable, or a trigger that missed changes could get rows from before the time it carries on from, and lose what changed in between. The history has to go back much further than the time between heartbeats. Once functions write to Postgres and read their own writes from Materialize, it also checks that Postgres replicates to Materialize, and that real-time recency is on if those reads rely on it.
- [ ] Migrations, which is a way to change a trigger, or the view it follows, without missing anything. A trigger can miss changes today when either one changes, and its `onResync` doesn't run. Restate keeps what a trigger has saved from one version of an app to the next, and leaves it to the app to handle a change. Materialize builds the new views beside the old ones, and then swaps them. What goes wrong today:
  - A deploy points a trigger at another view, or changes its columns. The two versions run side by side for a while and share the time the trigger has saved, and Restate runs each batch on the newest version. So a batch can reach the wrong version's code, or be skipped.
  - A deploy changes a trigger's `where`. It carries on from the time it had saved, so it isn't given the rows that were already there and only match the new one.
  - A deploy changes a function's arguments. A call that's still being tried is checked again against the new ones, so it can be refused after it has started.
  - A trigger is removed, and added back later. The changes made in between can be skipped. Renaming one is the same as removing it and adding another, so the new one starts from now.
  - A view is replaced in the database. Its trigger carries on from the time it had saved, so rows that only the new view has are never sent. Materialize can also replace a materialized view in place and pass on the difference, so check whether a trigger gets that.
  - Data changes shape while calls that hold it are waiting. The build could warn about a change that isn't safe.
  - A deploy goes back to an older version of Node. A trigger's time is saved in a format that a newer Node can read from an older one, and not always the other way round. Nobody has tried it.

### Proof

- [ ] First, find out how established open source infrastructure projects test themselves, and copy what fits. Read the test suites and CI of Linkerd and Drizzle, and of what colada runs on, such as Materialize, Restate, and Hive Gateway. For each one: what kinds of test it has, how it tests failures, whether it uses fuzzing, models, or a service such as Antithesis, and what it runs on every change or only before a release. The rest of this part depends on the answer.
- [ ] A crash test, which stops the worker, the connector, and Restate while a trigger's view changes, with two workers at once, and in the middle of a deploy. It also cuts a connection without closing it, and runs a handler for longer than five minutes, which have only been checked by hand. The tool comes from the item above. What has to be true:
  - The trigger misses no change, and gets them in order.
  - A batch only runs twice if something stopped while it was running.
  - If the database's history doesn't go back far enough, `onResync` gets the rows as they are now.
  - While a view is quiet, the time its trigger carries on from still moves forward.
- [ ] Fuzzing, starting with filters and the values in them.
- [ ] Models in Quint or TLA+ of the parts where order matters, such as a subscription's changes, shared views, and reconnecting.
- [ ] Test what we've only assumed: a client too slow to keep up, many subscriptions at once, a database login that can only read certain views, and the connector's metrics for its limits, waiting queries, and lost connections.
- [ ] The small gaps in today's tests. Nothing checks the worker's counts of runs and failures. Only the gateway's tests check the connector's measure of how far behind it is, and they go with GraphQL. CI installs colada on the lowest version of Node it promises, but runs no tests there. One of the connector's tests fails in any folder with the word private in its path.

### The release

- [ ] The README takes someone from nothing to a running app, using the example with only reads. npm shows each package's own README, and none of them has one yet. It says that an app goes into the namespace Helm installs it in, that the secret with the database's password has to be in that namespace too, and that a database in another namespace needs that in its host, such as `materialize.environment`. It says that colada is still changing, and links to the form for reporting a problem. It says to keep `.colada` out of git. It says that each copy of an app, such as dev and prod, needs a Restate of its own, since Restate knows an app by its name. It says that an app's `tsconfig.json` has to turn on `skipLibCheck`, or TypeScript finds about 50 mistakes in Drizzle's own types. It lists the settings that the database needs, such as strict serializable reads in Materialize, which is the default. It lists what's set at install and not in the app's config, which is where traces go and how much each service logs, and says where Prometheus finds the metrics. It says to turn on tracing in Restate too, since without it each run of a function is in a trace of its own. It says that Restate has to let the app's namespace in, since the worker calls Restate to run the triggers.

## Phase 4: New features and onboarding

What comes next once colada is right, and what it takes for someone new to build their own app on it. It isn't ready for production until phase 5.

### New features

- [ ] Work started by a view. positions-app gets a `limit_breaches` view, which lists positions over their limit, and a trigger on it that records an alert to acknowledge. It tests that no breach is missed or recorded twice, through restarts.
- [ ] Scheduled work. positions-app saves positions and prices at a cutoff, and positions gain day P&L. It tests work that runs exactly once, even if a pod dies at the cutoff. A schedule is another kind of trigger, declared the same way with a time in place of a view. To settle first is what happens to a run that's late, one that starts before the last has finished, and one at an hour that the clocks skip or repeat.
- [ ] An app can run on Postgres alone. A subscription runs its query again every second, or as often as the config says, and sends what's different. To settle first: a query that runs again can't start from an earlier time, so a row that comes and goes while the connector is down is lost. Postgres's own log of changes can, but only for tables, and for a few readers. The time of a batch can never go back, even when Postgres moves to a server whose clock is behind, or a trigger would skip the batch as one it has finished. The connector's code for Materialize also makes the batches and starts a subscription again, which any database needs, so that part moves out first.
- [ ] Functions in an app without Restate, which is the only way to call a worker today.
- [ ] Defaults and shortcuts, as a layer on the explicit API.
- [ ] Drizzle tables and views generated from the databases. For now the app writes them by hand. Drizzle's own tool reads parts of Postgres's catalog that Materialize doesn't list, so check first whether it works there.
- [ ] Maybe a state machine on a status column, as a layer on the core.

### For whoever builds the UI

- [ ] A typed client. For queries and functions, standard tools make one from an API's OpenAPI description, so that part may only need docs.
- [ ] A React hook for live data, `const { data, status } = useLiveQuery("positions")`, with the same name and results as Neon's, so a UI built for one is easy to move to the other. `data` is the rows as they are now, so a component never handles changes. A small client underneath applies the changes and reconnects, and works without React, for a grid that takes changes itself. Before building it, check whether Neon has documented its protocol, since its own packages are open source and take another server's address.
- [ ] After a write, a UI can show the change at once, and swap it for the real row when its live data catches up. Every function returns the time to wait for, worked out the same way as a read that waits for the app's own write. A stream's heartbeat shows that time has passed, even if the write changed nothing in that view.

### From nothing to a running app

- [ ] Someone can run and test their app on their own machine, without installing it on a cluster.
- [ ] One command that starts a new app, with a small app that builds, its config, and the right settings in its `package.json` and `tsconfig.json`.
- [ ] One command that builds an app and installs it. It takes two today, `colada build` and `helm install`.
- [ ] The messages that someone meets on a first install say what to do. The build prints nothing when it works. A file that isn't there gets Node's own error, and a wrong setting is called `default.database.port`. Helm asks for `restate.cluster`, but it has to be set as `worker.restate.cluster`.
- [ ] Maybe keep generated files in one folder, such as positions-app's `backend/generated/`.
- [ ] The full docs, with an example for each thing the SDK does. They come last, once the API has settled. CI runs the examples.

## Phase 5: Scale, security, and production

What it takes to run colada in production, with many clients, more than one copy of each service, and control over who can see what.

### Views that colada creates

- [ ] Views that an app defines itself, made at deploy and private unless clients are given them. The app says which schema colada creates them in, and the database login needs permission to create views there. The README can't say after this that colada creates nothing. To settle first:
  - How an app writes one. Drizzle has `.as(sql)` for a view with its own SQL, where a view that's already there has `.existing()`. Only the second compiles today.
  - How a view says its key when it groups rows.
  - Its SQL can read anything the login can, including views that colada isn't told about. Nobody can then drop or replace one of those while the app's view reads it, which could surprise the team that owns it.
  - How a view changes while the old version of the app is still reading it.
- [ ] A view for each distinct subscription. The connector creates it, clients with the same request share it, and it's dropped when the last one leaves. It uses the same schema and permission as the views that an app defines. Until then each subscription is work of its own for the database, even when many clients ask for the same thing. To settle first:
  - Who drops the views if the connector dies, and how two copies of the connector share one.
  - Whether a subscription to a whole view needs a second view over it, and whether one that only filters does.
  - What a client gets when it joins while another's rows are still loading, with a test for it.
  - The gateway turns its SQL into text in three places, which should be one first.
  - The client's values are written into a view's SQL, since a view takes no parameters, so they can't reach the logs that way.

### Scale

- [ ] A load test against a real Materialize, which also shows what each subscription costs. Include a query with related rows and a limit, which reads every column of its source, selected or not.
- [ ] More than one copy of each service, and upgrades while subscriptions are open.
- [ ] A trigger keeps up with a view that changes faster than its handler runs. Each batch of changes waits for the one before it today, so a handler that takes two seconds, on prices that change every second, falls further behind all day. Materialize can't merge changes made at different times. It keeps what a subscriber hasn't read in memory, and ends the subscription at 128 MiB. So the worker would merge them while the handler runs, which makes the waiting changes to a row into one, and works for any database. The handler then doesn't see the steps in between, such as a price that crossed a limit and came back, so a trigger has to ask for it.
- [ ] A limit on the size of a subscription's first batch, which is held in memory whole.
- [ ] A time limit on a query. One that never finishes holds its connection until its client leaves. The gRPC library has a limit for each call, but check that Materialize stops the work too. Clients and handlers also share `maxQueries`, so slow queries from clients can make handlers fail, which comes from reading the code.

### Running it

- [ ] Prometheus sees the first failure of each function and trigger. The count isn't there until then, so an alert on it going up misses the first one.
- [ ] The worker counts the calls it refuses because their arguments don't fit. Only the client knows about them today.
- [ ] A first install doesn't count failures that aren't any. Each trigger fails once a second until Restate has registered the worker, so an alert on that count goes off on every new install.
- [ ] A setting to trace only some requests. All of them are traced today.
- [ ] An old version of the worker that's still finishing its calls works with everything that's new around it. Restate's operator keeps one running until it's done, which could take days once there are timers. To settle first:
  - It has the connector's old address, so changing the connector's port at install cuts it off.
  - A new connector has to understand its calls. buf, which writes the contract's code, can also check that a change to the contract doesn't break them.
- [ ] A trigger carries on at once when its worker's pod is deleted. It can wait about 10 seconds today, while Restate tries the old pod's address. No change is lost.
- [ ] Whoever runs an app can pause a trigger, start it again, and make it start over with the rows as they are now. Today it runs from the moment it's deployed until it's removed.
- [ ] A service that's told to stop while its code is still loading ignores it, so Kubernetes waits 30 seconds and ends it. A small init process would cover that. The worker's image has one, and the connector's and the gateway's don't.
- [ ] A service that's told to stop finishes its queries first. Today the gateway and the connector cut them off.
- [ ] A service with thousands of traces to send, and nowhere to send them, takes about 40 seconds to stop, so Kubernetes ends it first. A shorter limit on sending them would cover that.
- [ ] A connection to the connector that never sends anything keeps it from stopping, until Kubernetes ends it.
- [ ] Decide whether colada needs a Kubernetes operator of its own. Kubernetes, Helm, and Restate's operator do everything so far. It would take a job that has to carry on after an install, such as cleaning up views that a stopped connector left behind, or an upgrade whose steps Helm can't put in order.
- [ ] The charts pass kube-linter, a standard checker of Kubernetes files, and CI runs it. It finds four things missing from both the connector and the gateway today, and the worker's pod has the same gaps. Nothing says how much memory or CPU a service needs, so one that leaks can use up its whole machine, and nothing says that it never runs as root or writes to its own disk.
- [ ] The chart takes the name of a Secret for a private registry. Today the namespace's default service account has to have it, or the cluster needs access of its own.
- [ ] A guide to an environment that looks like a firm's, which colada only binds to.

### Access

- [ ] Which websites can read the gateway. Hive Gateway allows any of them by default, so a page open in someone's browser can read whatever that browser can reach. It allows credentials too, so with logins kept in cookies, any website could read as whoever is visiting it.
- [ ] Logins, and each user seeing only their own rows. Hive Gateway has a plugin that checks login tokens. Nothing found so far limits the rows, so the gateway may have to filter every view. positions-app gets two seed books, and users with a role (trader, approver, or viewer) and their books. Trades record their book, who requested them, and who answered. It tests subscriptions that send each user only their books' rows, a guard that reads the caller so nobody approves their own trade, and a record of who did what.
- [ ] Permissions on columns.
- [ ] Only the gateway and the app's own services can reach the connector, since it runs any SQL its login allows.
- [ ] Only the app's own worker can put a job in a trigger's queue. Anything that can reach Restate can do it today, and a batch with a time far ahead makes the trigger skip every change until then.
- [ ] Test that no log or trace ever holds a client's values, at any level. The gateway logs each request's path and the name its client gives it, and a client can put anything in either. Its traces hold more: the text of each query, with any value written into it, the whole address of a request made with GET, variables included, any value that an error quotes, and headers such as the one with the client's IP address.
- [ ] Encrypted connections to the database.
- [ ] Encrypted traffic between services, and rules for which may call which, from a service mesh. Linkerd is the first to try. colada doesn't install one or need one.

## Later

- Orders filled by an outside venue, in positions-app. Limit orders pass the same limit check and go to a stand-in venue over Kafka. Fills come back in parts as trades with an order id, and cancel stops the remainder. It tests a parent with children, a lifecycle driven from outside, a fill delivered twice booking once, and a cancel racing a fill. There's no matching engine, since matching is the venue's job.
- Commit a function's write and the work it schedules together, through an outbox table in the app's Postgres. colada would create that table, and it creates nothing in Postgres today, so it needs a decision first.
- Let Materialize pair the old and new row of an update, with `ENVELOPE DEBEZIUM`, once that's out of private preview. The connector pairs them itself today.
- Keep a client's subscriptions at one timestamp. A timestamp would be released on a connection only once every subscription on it has passed it, so the slowest one sets the pace. Different clients still see each timestamp at their own pace.
- Let an app define its own materialized views. A Job at deploy time would build them in a copy of the schema and cluster, wait until they catch up, then swap them in, as Materialize's blue/green deploys do with dbt. Read mz-deploy first.
- The connector says which views it has, and whether each one can be queried, streamed, or both. The gateway asks it, in place of reading the views from `schema.yaml`. It fits the first database that can be queried but not streamed, such as Postgres.
- Other databases, such as RisingWave and Feldera. Neither has been tried with this design. RisingWave only subscribes to a table or a materialized view, through an object made for it, and not to a SELECT. A trigger on a view fits that, and so does a stream of one, but a client's filters don't. It also sends nothing while a view is quiet, so its adapter would have to work out the time.
- Consider Bun or Deno in place of Node. In a trial on a Mac, all three services ran on Bun 1.5.0 with no change to their code, at very roughly 1.5 times the queries per second. To settle first:
  - Two open Bun bugs touch what the services do. One crashes an HTTP server that runs for a long time (oven-sh/bun #46993), and one leaves idle connections open when a server stops (oven-sh/bun #49375).
  - The gRPC library between the gateway and the connector doesn't say it supports either. Restate's and Hive Gateway's libraries say they support Bun.
  - A trigger's time is saved in a format of Node's, and Bun writes its own, by its docs. So a running app would lose its place if it moved.
  - Linux, tracing, and long runs weren't tried.
  - Deno's makers have said they'll stop developing its runtime.
- Not tested by positions-app yet: changes after booking, such as cancelling, amending, or back-dating a trade, stale prices, business calendars and settlement dates, reconciliation against an outside statement, market data volume, and rebuilding a view after its SQL changes.
