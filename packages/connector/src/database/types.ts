import type { JsonValue } from "@bufbuild/protobuf";

// What the API asks of a database
export interface Database {
	// The rows a statement selects, once
	query(statement: Statement, signal: AbortSignal): Promise<Row[]>;
	// The same rows, then every change to them, until the signal aborts. A subscription can leave out the rows.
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
	// Whether the rows come first, before any changes
	snapshot: boolean;
	// The timestamp to start from, or none for now. The rows are as they were then, and the changes are the ones
	// after it.
	from?: bigint;
}

// A row's values, in the order the statement selects them
export type Row = JsonValue[];

// One timestamp's changes. A subscription's first batch is its rows as inserts, and is empty when it has none or
// leaves them out.
export interface Batch {
	timestamp: bigint;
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

// A subscription asked to start from a timestamp that's before the database's history
export class TimestampTooOldError extends Error {
	constructor(from: bigint) {
		super(`The database's history doesn't go back to ${String(from)}`);
	}
}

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
