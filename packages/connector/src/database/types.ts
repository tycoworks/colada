import type { MessageInitShape } from "@bufbuild/protobuf";
import type { ChangeSchema, Selection } from "@tycoworks/colada-protocol";

// The contract's types that a database uses. The rest of this folder imports them from here, so a
// database could have types of its own by changing this file and converting in the API.
export { Operation, type Selection } from "@tycoworks/colada-protocol";

// What the API asks of a database
export interface Database {
	// The rows a selection picks from a source, once
	query(
		source: string,
		selection: Selection,
		signal: AbortSignal,
	): Promise<Batch>;
	// The same rows, then every change to them, until the signal aborts
	subscribe(
		source: string,
		selection: Selection,
		signal: AbortSignal,
	): AsyncIterable<Batch>;
}

// One timestamp's changes. A call's first batch is its rows as inserts, even when it has none.
export interface Batch {
	timestamp: bigint;
	changes: Change[];
}

export type Change = MessageInitShape<typeof ChangeSchema>;
