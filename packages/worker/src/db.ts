// Reads the app's database for its code, through the connector
import {
	keyOf,
	type Changes,
	type Db,
	type RowOf,
	type View,
} from "@tycoworks/colada";
import type { Batch, Connector, Row } from "@tycoworks/colada-common";
import { nodePgCodecs } from "drizzle-orm/node-postgres/codecs";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pg-proxy";

// Drizzle writes the SQL, and makes each row the object that its view describes
export function createDb(connector: Connector): Db {
	const db = drizzle(
		async (sql, params) => ({ rows: await connector.query({ sql, params }) }),
		{ codecs: nodePgCodecs },
	);
	return { query: (view) => db.select().from(view) };
}

// Every change to a view from now on, with each row the object that its view describes
export async function* subscribe<V extends View>(
	connector: Connector,
	view: V,
	signal: AbortSignal,
): AsyncGenerator<Batch<RowOf<V>>> {
	const subscription = {
		statement: new QueryBuilder().select().from(view).toSQL(),
		key: [keyOf(view)],
		snapshot: false,
	};
	const batches = connector.subscribe(subscription, signal);
	for await (const { timestamp, changes } of batches) {
		// The first batch has no changes, since the subscription leaves out the rows
		if (!isEmpty(changes)) {
			yield { timestamp, changes: await toChanges(view, changes) };
		}
	}
}

function isEmpty({ inserts, updates, deletes }: Changes<Row>): boolean {
	return inserts.length + updates.length + deletes.length === 0;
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
