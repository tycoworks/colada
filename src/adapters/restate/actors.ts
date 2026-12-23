// The steps a row's machine runs, as xstate actors. Restate runs them today.
import { fromHandler } from "@restatedev/xstate";
import { getColumns, getColumnTable } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { queue } from "../../core/index.ts";
import type { Context } from "./context.ts";
import { virtualObject } from "./queue.ts";

// A step under the row's own key, given the key. Its result is recorded, so a retry doesn't run it
// again.
export function task(name: string, run: (key: string) => Promise<void>) {
	return fromHandler(async ({ ctx }) => {
		await ctx.run(name, () => run(ctx.key));
	});
}

// A step taken in turns: one at a time for each value of the row's per column, across every row, so
// two rows can't both count on the same rows of a view. With no per, every turn waits for the one
// before. It's given the row's values, which the machine passes as the actor's input. failed runs
// when the step fails for good, before the next turn.
export function turn<O>(
	name: string,
	per: PgColumn | undefined,
	handlers: {
		run: (row: Record<string, unknown>, context: Context) => Promise<O>;
		failed?: (
			row: Record<string, unknown>,
			context: Context,
		) => Promise<unknown>;
	},
) {
	const object = virtualObject(queue(name), { run: handlers });
	const perKey =
		per &&
		Object.entries(getColumns(getColumnTable<PgTable>(per))).find(
			([, column]) => column === per,
		)?.[0];
	const actor = fromHandler<O, Record<string, unknown>>(({ input, ctx }) =>
		ctx.objectClient(object, perKey ? String(input[perKey]) : name).run(input),
	);
	return { actor, object };
}
