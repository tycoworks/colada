// Reads a view's rows. The view becomes SQL for the connector, and the values that come back become the rows it
// describes.
import type { RowOf, View } from "@tycoworks/colada";
import type { Connector } from "@tycoworks/colada-common";
import { nodePgCodecs } from "drizzle-orm/node-postgres/codecs";
import { drizzle } from "drizzle-orm/pg-proxy";

export async function query<V extends View>(
	connector: Connector,
	view: V,
): Promise<RowOf<V>[]> {
	const db = drizzle(
		async (sql, params) => ({ rows: await connector.query({ sql, params }) }),
		{ codecs: nodePgCodecs },
	);
	return db.select().from(view);
}
