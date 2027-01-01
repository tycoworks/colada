# Roadmap

Colada's roadmap has five phases, and each one ends before the next begins. A phase ends when:

- An app that uses the phase's features runs in the [test environment](https://github.com/tycoworks/test-environment), and Prometheus collects the app's metrics.
- Tests stop services and cut connections, and the phase's rules still hold, such as "a client always ends up with the same rows as the view".
- The docs show how to use those features.

## 1. Live reads

Send clients the rows of the views you already have, and then each change as it happens. An app in this phase needs only a streaming database.

- Take out functions, since the next phase rebuilds them on Postgres
- [Replace GraphQL with a plain HTTP API](https://github.com/tycoworks/colada/issues/28)
- Send every digit of a number, and errors that say what went wrong
- Find an app's queries in its folder, so you don't have to list them in `app.ts`
- Deploy an app with `colada deploy`, and run one on your own machine with `colada dev`
- Finish clients' queries before Kubernetes stops a service, and limit the memory each service uses
- Write the rules for live reads, and test them

## 2. Functions

Write to your Postgres database. Each function is one transaction, so Postgres saves all of its writes or none of them.

- Write to tables
- Let clients call functions at the same address as the app's queries
- Tell a client why a function failed
- Write the rules for functions, and test them

## 3. Workflows

Run code that has several steps, waits, or starts without a client calling it. Colada will run it with [DBOS](https://github.com/dbos-inc/dbos-transact-ts), a library that keeps its records in your Postgres database, so you don't have to install another platform.

- Add steps, so code that crashes halfway carries on from the last step it finished
- Add queues, so calls run one at a time where the order matters
- Add timers and schedules
- Let your code read a view that already includes what the code just wrote
- Add [triggers](https://github.com/tycoworks/colada/issues/25), which run a function when a view changes
- Move [positions-app](https://github.com/tycoworks/positions-app), an example trading app, to Colada
- Write the rules for workflows, and test them

## 4. Easier to build on

- [Let an app define its own views](https://github.com/tycoworks/colada/issues/24)
- Add a typed client, and a React hook for live data
- Generate the Drizzle code for tables and views that are already in the database
- Start a new app with one command

## 5. Production

- Log users in, and show each one only their own rows
- Encrypt connections, and limit which services can reach each other
- Run several copies of each service, and upgrade them while clients are connected
- Run one database query for all the clients that ask for the same rows

## Later

- Send changes over WebSockets too
- Run an app on Postgres alone, with no streaming database
- Support more streaming databases
