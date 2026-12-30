// Follows the changes to a view. The view becomes SQL for the connector, and the values that come back become the rows
// it describes.
import {
	log,
	type Batch,
	type Connector,
	type RowValues,
} from "@tycoworks/colada-common";
import type { Changes, Row, View } from "@tycoworks/colada-sdk";
import { getColumns, getViewName, type SQL } from "drizzle-orm";
import { nodePgCodecs } from "drizzle-orm/node-postgres/codecs";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pg-proxy";

// Every change to a view since a time, or from now on if there's no time. With a where, that's only the rows that match
// it. The first batch has a time, but no changes. It says so if the subscription had to start again, since the database
// couldn't go back that far.
export async function* subscribe<V extends View>(
	connector: Connector,
	view: V,
	where: SQL | undefined,
	from: bigint | undefined,
	heartbeatMs: number,
	signal: AbortSignal,
): AsyncGenerator<Batch<Row<V>>> {
	const subscription = {
		statement: new QueryBuilder().select().from(view).where(where).toSQL(),
		key: keyOf(view),
		snapshot: false,
		from,
		heartbeatMs,
	};
	const batches = connector.subscribe(subscription, signal);
	for await (const { timestamp, restarted, changes } of batches) {
		if (restarted) {
			log.warn(
				{ view: getViewName(view) },
				"Changes were missed, since the database no longer has them",
			);
		}
		yield { timestamp, restarted, changes: await toChanges(view, changes) };
	}
}

// Every column marked with .primaryKey(), by its name in the database
function keyOf(view: View): string[] {
	return Object.values(getColumns(view))
		.filter(({ primary }) => primary)
		.map(({ name }) => name);
}

// The same changes, with each row the object that its view describes
async function toChanges<V extends View>(
	view: V,
	{ inserts, updates, deletes }: Changes<RowValues>,
): Promise<Changes<Row<V>>> {
	const rows = await toRows(
		view,
		updates.map(({ row }) => row),
	);
	const oldRows = await toRows(
		view,
		updates.map(({ oldRow }) => oldRow),
	);
	return {
		inserts: await toRows(view, inserts),
		updates: rows.map((row, index) => ({ row, oldRow: oldRows[index] })),
		deletes: await toRows(view, deletes),
	};
}

// Drizzle only makes rows from a query's results, so the values are given to it as the results of one
async function toRows<V extends View>(
	view: V,
	rows: RowValues[],
): Promise<Row<V>[]> {
	const db = drizzle(() => Promise.resolve({ rows }), { codecs: nodePgCodecs });
	return db.select().from(view);
}
