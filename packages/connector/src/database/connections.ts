// The connections to a database. Queries share a pool of them, and each subscription has one to itself. A
// call that's stopped closes its connection, which fails its statement, so the caller isn't kept waiting.
import { log } from "@tycoworks/colada-common";
import pg from "pg";
import type { Metrics, Usage } from "./metrics.ts";
import {
	DatabaseUnavailableError,
	InvalidStatementError,
	TooManySubscriptionsError,
} from "./types.ts";
import { parserOf } from "./values.ts";

export interface DatabaseSettings {
	host: string;
	port: number;
	user: string;
	// Empty for a database that doesn't ask for one
	password: string;
	name: string;
	// The most queries running at once, each on a connection from the pool. More than that wait for one.
	maxQueries: number;
	// The most subscriptions open at once, each on a connection of its own
	maxSubscriptions: number;
	// How long a call waits for a connection, whether a new one or a free one
	connectionTimeoutMs: number;
}

// How long a connection is silent before the system checks that the database is still there
const KEEP_ALIVE_DELAY_MS = 10_000;

// How node-postgres runs each statement
const STATEMENT_OPTIONS = {
	// Gives each row as a list of values, in the order the SQL selects them
	rowMode: "array",
	// Refuses more than one statement
	queryMode: "extended",
} as const;

export function openConnections(settings: DatabaseSettings, metrics: Metrics) {
	const { maxQueries, maxSubscriptions } = settings;
	const options = toOptions(settings);
	const pool = openPool(options, maxQueries);
	pool.on("connect", (connection) => {
		metrics.countIfLost(connection);
	});
	const subscriptions = new Set<pg.Client>();

	return {
		usage: (): Usage => ({
			queries: pool.totalCount - pool.idleCount,
			subscriptions: subscriptions.size,
			waiting: pool.waitingCount,
		}),

		// Does a query's work on a connection from the pool, and gives the connection back
		async forQuery<T>(
			signal: AbortSignal,
			work: (connection: pg.ClientBase) => Promise<T>,
		): Promise<T> {
			const connection = await orUnavailable(pool.connect());
			const close = () => void connection.end();
			signal.addEventListener("abort", close);
			try {
				signal.throwIfAborted();
				const result = await work(connection);
				connection.release();
				return result;
			} catch (error) {
				// Its transaction may still be open, so the connection isn't used again
				connection.release(true);
				throw error;
			} finally {
				signal.removeEventListener("abort", close);
			}
		},

		// Does a subscription's work on a new connection, and closes it. Over the limit it fails at once, since
		// the open subscriptions may never end.
		async *forSubscription<T>(
			signal: AbortSignal,
			work: (connection: pg.ClientBase) => AsyncIterable<T>,
		): AsyncGenerator<T> {
			if (subscriptions.size >= maxSubscriptions) {
				throw new TooManySubscriptionsError(maxSubscriptions);
			}
			const connection = new pg.Client(options);
			subscriptions.add(connection);
			connection.on("end", () => subscriptions.delete(connection));
			ignoreErrors(connection);
			metrics.countIfLost(connection);

			await orUnavailable(connection.connect());
			const close = () => void connection.end();
			signal.addEventListener("abort", close);
			try {
				signal.throwIfAborted();
				yield* work(connection);
			} finally {
				close();
			}
		},
	};
}

// Runs one statement
export async function run<Values extends unknown[]>(
	connection: pg.ClientBase,
	statement: pg.QueryConfig,
): Promise<pg.QueryArrayResult<Values>> {
	try {
		return await connection.query<Values>({
			...STATEMENT_OPTIONS,
			...statement,
		});
	} catch (error) {
		// The database sent the error, or the connection did
		throw error instanceof pg.DatabaseError
			? new InvalidStatementError(error.message)
			: new DatabaseUnavailableError({ cause: error });
	}
}

function openPool(options: pg.ClientConfig, max: number): pg.Pool {
	const pool = new pg.Pool({
		...options,
		max,
		// Idle connections don't hold the process open once the server has stopped
		allowExitOnIdle: true,
	});
	pool.on("connect", ignoreErrors);
	// A connection that fails while idle leaves the pool. The error holds the whole connection, so only its
	// message is logged.
	pool.on("error", (error) => {
		log.warn({ reason: error.message }, "Lost an idle connection");
	});
	return pool;
}

// A connection that fails while it's in use also fails its statement, which is where that error is handled
function ignoreErrors(connection: pg.ClientBase) {
	connection.on("error", () => undefined);
}

async function orUnavailable<T>(connecting: Promise<T>): Promise<T> {
	try {
		return await connecting;
	} catch (error) {
		throw new DatabaseUnavailableError({ cause: error });
	}
}

function toOptions(settings: DatabaseSettings) {
	const { host, port, user, password, name, connectionTimeoutMs } = settings;
	return {
		host,
		port,
		user,
		password,
		database: name,
		connectionTimeoutMillis: connectionTimeoutMs,
		keepAlive: true,
		keepAliveInitialDelayMillis: KEEP_ALIVE_DELAY_MS,
		types: { getTypeParser: parserOf },
	};
}
