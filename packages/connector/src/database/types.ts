import type { JsonValue } from "@bufbuild/protobuf";

// What the API asks of a database
export interface Database {
	// The rows a statement selects, once
	query(statement: Statement, signal: AbortSignal): Promise<Row[]>;
	// The same rows, then every change to them, until the signal aborts. A subscription can leave out the rows. It can end
	// by itself, when its rows can never change.
	subscribe(
		subscription: Subscription,
		signal: AbortSignal,
	): AsyncIterable<Batch>;
	// Fails if the database can't be reached, or refuses the login
	check(signal: AbortSignal): Promise<void>;
}

// A SELECT, which names its parameters $1, $2, and so on
export interface Statement {
	sql: string;
	params: unknown[];
}

// A statement to follow, rather than run once
export interface Subscription {
	statement: Statement;
	// The columns that identify a row, by name
	key: string[];
	// Whether the rows come first when it starts, before any changes
	snapshot: boolean;
	// The timestamp to carry on from, with only the changes after it. It starts again from now if the database's history
	// doesn't go back that far.
	from?: bigint;
	// How many milliseconds can pass with nothing to send before a heartbeat comes, which is an empty batch with the
	// latest timestamp. None come unless it's given.
	heartbeatMs?: number;
}

// A row's values, in the order the statement selects them
export type Row = JsonValue[];

// One timestamp's changes. A subscription's first batch is its rows as inserts, and is empty when it has none, leaves
// them out, or carries on from a timestamp. A later one is only empty when it's a heartbeat.
export interface Batch {
	// In milliseconds since 1970. It never goes back, even in a later subscription.
	timestamp: bigint;
	// Whether the subscription had to start again. Only its first batch can say so.
	restarted: boolean;
	inserts: Row[];
	updates: Update[];
	// Rows as they were
	deletes: Row[];
}

// A row that changed
export interface Update {
	// As it is now
	row: Row;
	// As it was
	oldRow: Row;
}

// A statement, or a subscription's key, that can't be used. The message says why.
export class InvalidStatementError extends Error {}

// The database couldn't be reached, or went away. The cause says how.
export class DatabaseUnavailableError extends Error {
	constructor(options: ErrorOptions) {
		super("The database is unavailable", options);
	}
}

// Every subscription the settings allow is open
export class TooManySubscriptionsError extends Error {
	constructor(limit: number) {
		super(`All ${String(limit)} subscriptions are in use`);
	}
}
