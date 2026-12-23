// Materialize, as an app's replica
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { valueOf, type Database, type Setting } from "../core/index.ts";

// The instance at this URL
export function materialize(url: Setting): Database {
	return {
		// Each read waits until Materialize has every change its sources had when the read was sent, so a
		// read straight after a write to a source sees it. A connection that drops while idle is replaced on
		// the next statement.
		connect: () => {
			const pool = new pg.Pool({
				connectionString: valueOf(url),
				options: "-c real_time_recency=true",
			});
			pool.on("error", (error: Error) => {
				console.warn(`Materialize connection lost: ${error.message}`);
			});
			return drizzle({ client: pool });
		},
	};
}
