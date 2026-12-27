// Finds a source's columns, and writes them in SQL
import { lookup, type Column } from "@tycoworks/colada-common";
import { sql, type SQL } from "drizzle-orm";
import type { Source } from "../config/types.ts";

export function columnOf({ name, columns }: Source, column: string): Column {
	return lookup(columns, column, `'${name}' has no column '${column}'`);
}

export function identifier(name: string): SQL {
	return sql`${sql.identifier(name)}`;
}

// A column with its view's name before it, as in "positions"."symbol"
export function qualified({ view }: Source, column: Column): SQL {
	return sql`${identifier(view)}.${identifier(column.name)}`;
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
