// Materialize, as an app's replica
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { Column, View } from "../build/pull.ts";
import { valueOf, type Database, type Setting } from "../config.ts";
import { select } from "./select.ts";

// Materialize's names for the column types a view can have, as Drizzle's builders. drizzle-kit has its
// own map for Postgres, but it can't read Materialize's catalog yet.
const builders: Record<string, Pick<Column, "builder" | "options">> = {
	smallint: { builder: "smallint" },
	integer: { builder: "integer" },
	bigint: { builder: "bigint", options: { mode: "number" } },
	numeric: { builder: "numeric" },
	real: { builder: "real" },
	"double precision": { builder: "doublePrecision" },
	text: { builder: "text" },
	"character varying": { builder: "varchar" },
	boolean: { builder: "boolean" },
	date: { builder: "date" },
	"timestamp without time zone": { builder: "timestamp" },
	"timestamp with time zone": {
		builder: "timestamp",
		options: { withTimezone: true },
	},
	uuid: { builder: "uuid" },
	jsonb: { builder: "jsonb" },
};

interface ColumnRow {
	view: string;
	name: string;
	type: string;
	nullable: boolean;
}

// The views and materialized views in the database's public schema
async function views(url: string): Promise<View[]> {
	const rows = await select<ColumnRow>(
		"Materialize",
		url,
		`select o.name as view, c.name, c.type, c.nullable
			from mz_catalog.mz_columns c
			join mz_catalog.mz_objects o on o.id = c.id
			join mz_catalog.mz_schemas s on s.id = o.schema_id
			join mz_catalog.mz_databases d on d.id = s.database_id
			where s.name = 'public' and d.name = current_database()
				and o.type in ('view', 'materialized-view')
			order by o.name, c.position`,
	);
	const found = new Map<string, View>();
	for (const row of rows) {
		const type = builders[row.type] as Column | undefined;
		if (!type)
			throw new Error(
				`${row.view}.${row.name} is ${row.type}, which colada can't describe yet`,
			);
		const view = found.get(row.view) ?? { name: row.view, columns: [] };
		found.set(row.view, view);
		view.columns.push({ ...type, name: row.name, notNull: !row.nullable });
	}
	return [...found.values()];
}

// The tables a Postgres source copies, each with the Postgres table it copies. mz_internal is
// Materialize's own catalog, which it may change between releases.
async function copies(url: string): Promise<Record<string, string>> {
	const rows = await select<{ name: string; upstream: string }>(
		"Materialize",
		url,
		`select t.name, p.table_name as upstream
			from mz_internal.mz_postgres_source_tables p
			join mz_catalog.mz_tables t on t.id = p.id
			join mz_catalog.mz_schemas s on s.id = t.schema_id
			where s.name = 'public' and p.schema_name = 'public'
			order by t.name`,
	);
	return Object.fromEntries(rows.map(({ name, upstream }) => [name, upstream]));
}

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
		pull: async () => ({
			code: "",
			views: await views(valueOf(url)),
			enums: {},
			copies: await copies(valueOf(url)),
		}),
	};
}
