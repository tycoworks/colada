import type { JsonValue } from "@bufbuild/protobuf";
import type { Operation } from "@tycoworks/colada-protocol";

// The rest of this folder imports the contract's types from here
export { Operation } from "@tycoworks/colada-protocol";

// What the API asks of a database
export interface Database {
	// The rows a statement selects, once
	query(statement: Statement, signal: AbortSignal): Promise<Batch>;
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

// One timestamp's changes. A call's first batch is its rows as inserts, even when it has none.
export interface Batch {
	timestamp: bigint;
	changes: Change[];
}

export interface Change {
	operation: Operation;
	// The row's values, in the order the SQL selects them
	row: JsonValue[];
}
