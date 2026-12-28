// Reads the app's database for its mutations, through the connector
import type { Db } from "@tycoworks/colada";
import type { Connector } from "@tycoworks/colada-common";
import { nodePgCodecs } from "drizzle-orm/node-postgres/codecs";
import { drizzle } from "drizzle-orm/pg-proxy";

// Drizzle writes the SQL, and makes each row the object that its view describes
export function createDb(connector: Connector): Db {
	const db = drizzle(
		async (sql, params) => ({ rows: await connector.query({ sql, params }) }),
		{ codecs: nodePgCodecs },
	);
	return { query: (view) => db.select().from(view) };
}
