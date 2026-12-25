import type { JsonValue } from "@bufbuild/protobuf";
import type { Operation } from "@tycoworks/colada-protocol";

// The rest of this folder imports the contract's types from here
export { Operation } from "@tycoworks/colada-protocol";

// What the API asks of a database
export interface Database {
	// The rows a statement selects, once
	query(statement: Statement, signal: AbortSignal): Promise<Row[]>;
	// The same rows, then every change to them, until the signal aborts. The key is the columns that
	// identify a row, by their places in it.
	subscribe(
		statement: Statement,
		key: number[],
		signal: AbortSignal,
	): AsyncIterable<Batch>;
}

// A SELECT, which names its parameters $1, $2, and so on
export interface Statement {
	sql: string;
	params: JsonValue[];
}

// A row's values, in the order the SQL selects them
export type Row = JsonValue[];

// One timestamp's changes. A subscription's first batch is its rows as inserts, even when it has none.
export interface Batch {
	timestamp: bigint;
	changes: Change[];
}

export interface Change {
	operation: Operation;
	row: Row;
}

// The database refused a statement. The message is the database's reason.
export class InvalidStatementError extends Error {}

// The database couldn't be reached, or went away. The cause says how.
export class DatabaseUnavailableError extends Error {
	constructor(options: ErrorOptions) {
		super("The database is unavailable", options);
	}
}
