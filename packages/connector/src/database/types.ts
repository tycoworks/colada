import type { JsonValue } from "@bufbuild/protobuf";

// What the API asks of a database
export interface Database {
	// The rows a statement selects, once
	query(statement: Statement, signal: AbortSignal): Promise<Result>;
	// The same rows, then every change to them, until the signal aborts. The key is the columns that
	// identify a row, by name.
	subscribe(
		statement: Statement,
		key: string[],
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

// What the SQL selects, in its order
interface Column {
	name: string;
	// The database's name for its type, or its number if there's no name for it here
	type: string;
}

// A row's values, in the columns' order
export type Row = JsonValue[];

export interface Result {
	columns: Column[];
	rows: Row[];
}

// One timestamp's changes. A subscription's first batch is its rows as inserts, even when it has none.
export interface Batch {
	// Only the first batch has them
	columns: Column[];
	timestamp: bigint;
	inserts: Row[];
	// Rows as they are now
	updates: Row[];
	// Rows as they were
	deletes: Row[];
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
