// Postgres, as an app's primary database
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import { valueOf, type Database, type Setting } from "../core/index.ts";

// An entry in drizzle-kit's snapshot of a database. An enum's entry carries its values.
interface Entry {
	entityType: string;
	name: string;
	values?: string[];
}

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
		// drizzle-kit writes Drizzle code for its tables and enums, and a snapshot with each enum's values,
		// into a folder of its own, which this deletes once it has read them. drizzle-kit is only needed to
		// pull, so it loads then.
		pull: async () => {
			const out = mkdtempSync(join(tmpdir(), "colada-pull-"));
			try {
				const { pull } = await import("drizzle-kit/cli");
				const pulled = await pull({
					dialect: "postgresql",
					url: valueOf(url),
					out,
				});
				if (pulled.status !== "ok")
					throw new Error(
						`drizzle-kit couldn't pull from Postgres: ${JSON.stringify(pulled.error)}`,
					);
				const { ddl } = JSON.parse(
					readFileSync(pulled.snapshotPath, "utf8"),
				) as { ddl: Entry[] };
				return {
					code: readFileSync(pulled.schemaPath, "utf8"),
					views: [],
					enums: Object.fromEntries(
						ddl
							.filter((entry) => entry.entityType === "enums")
							.map((entry) => [entry.name, entry.values ?? []]),
					),
					copies: {},
				};
			} finally {
				rmSync(out, { recursive: true, force: true });
			}
		},
	};
}
