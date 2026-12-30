// The database as app code sees it. Each query becomes SQL for the connector, and the values that come back become the
// rows it describes.
import type { Connector } from "@tycoworks/colada-common";
import type { Db } from "@tycoworks/colada-sdk";
import { nodePgCodecs } from "drizzle-orm/node-postgres/codecs";
import { drizzle } from "drizzle-orm/pg-proxy";

export function createDb(connector: Connector): Db {
	return drizzle(
		async (sql, params) => ({ rows: await connector.query({ sql, params }) }),
		{ codecs: nodePgCodecs },
	);
}
