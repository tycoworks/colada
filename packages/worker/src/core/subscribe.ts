// Follows the changes to a view. The view becomes SQL for the connector, and the values that come back become the rows
// it describes.
import { keyOf, type Changes, type RowOf, type View } from "@tycoworks/colada";
import {
	isTooOld,
	log,
	type Batch,
	type Connector,
	type Row,
} from "@tycoworks/colada-common";
import { getViewName } from "drizzle-orm";
import { nodePgCodecs } from "drizzle-orm/node-postgres/codecs";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pg-proxy";

// Every change to a view since a time. It starts from now if there's no time, or if the database no longer has the
// changes since then. The first batch has a time, but no changes.
export async function* subscribe<V extends View>(
	connector: Connector,
	view: V,
	from: bigint | undefined,
	signal: AbortSignal,
): AsyncGenerator<Batch<RowOf<V>>> {
	try {
		yield* changesSince(connector, view, from, signal);
	} catch (error) {
		if (!isTooOld(error)) {
			throw error;
		}
		log.warn(
			{ err: error, view: getViewName(view) },
			"Changes were missed, since the database no longer has them",
		);
		yield* changesSince(connector, view, undefined, signal);
	}
}

async function* changesSince<V extends View>(
	connector: Connector,
	view: V,
	from: bigint | undefined,
	signal: AbortSignal,
): AsyncGenerator<Batch<RowOf<V>>> {
	const subscription = {
		statement: new QueryBuilder().select().from(view).toSQL(),
		key: [keyOf(view)],
		snapshot: false,
		from,
	};
	const batches = connector.subscribe(subscription, signal);
	for await (const { timestamp, changes } of batches) {
		yield { timestamp, changes: await toChanges(view, changes) };
	}
}

// The same changes, with each row the object that its view describes
async function toChanges<V extends View>(
	view: V,
	{ inserts, updates, deletes }: Changes<Row>,
): Promise<Changes<RowOf<V>>> {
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
	rows: Row[],
): Promise<RowOf<V>[]> {
	const db = drizzle(() => Promise.resolve({ rows }), { codecs: nodePgCodecs });
	return db.select().from(view);
}
