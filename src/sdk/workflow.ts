// A workflow: a table's status column, with each status listing where a row can go next, and when.
// workflow() checks it and gives it back as written. The core builds an xstate machine from it when the
// server starts, and runs it for each row.
import type { PgColumn } from "drizzle-orm/pg-core";
import { check, type State, type Value, type Workflow } from "../core/index.ts";

export type { Workflow };

// True where the value is false
export function not(value: Value<boolean>): Value<boolean> {
	return { ...value, negated: !value.negated };
}

// A mistake in the workflow shows up as the file that writes it loads
export function workflow<S extends string>(
	status: PgColumn & { _: { data: S } },
	states: Partial<Record<S, State<S>>>,
	options: { failed: S },
): Workflow<S> {
	const written = { status, states, failed: options.failed };
	check(written);
	return written;
}
