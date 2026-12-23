// Postgres, as an app's primary database
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { valueOf, type Database, type Setting } from "../core/index.ts";

// The database at this URL
export function postgres(url: Setting): Database {
	return {
		// A connection that drops while idle is replaced on the next statement
		connect: () => {
			const pool = new pg.Pool({ connectionString: valueOf(url) });
			pool.on("error", (error: Error) => {
				console.warn(`Postgres connection lost: ${error.message}`);
			});
			return drizzle({ client: pool });
		},
	};
}
