// Writes the SQL for what a request selects
import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import type { Column, Source } from "./config/types.ts";

// Drizzle only writes the SQL here. The connector runs it.
const dialect = new PgDialect();

// Each row's values are in the columns' order
export function selectRows(source: Source, columns: Column[]): string {
	const names = columns.map(({ from }) => sql.identifier(from));
	const statement = sql`select ${sql.join(names, sql`, `)} from ${sql.identifier(source.view)}`;
	return dialect.sqlToQuery(statement).sql;
}
