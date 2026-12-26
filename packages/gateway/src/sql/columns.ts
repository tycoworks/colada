// Writes columns, and the names of views, in SQL
import { sql, type SQL } from "drizzle-orm";
import type { Column } from "../config/types.ts";

export function identifier(name: string): SQL {
	return sql`${sql.identifier(name)}`;
}

// What puts a column's values in order. An enum's values go by their places in its list, and the rest go as the
// database has them.
export function rank(column: Column, value: SQL): SQL {
	if (!column.enum) {
		return value;
	}
	const values = column.enum.values.map((name) => sql`${name}`);
	return sql`array_position(array[${sql.join(values, sql`, `)}], ${value})`;
}
