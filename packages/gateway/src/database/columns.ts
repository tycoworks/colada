// Finds a view's columns, and writes them and the view's name in SQL
import { lookup, type Column, type View } from "@tycoworks/colada-common";
import { sql, type SQL } from "drizzle-orm";

export function columnOf({ name, columns }: View, column: string): Column {
	return lookup(columns, column, `'${name}' has no column '${column}'`);
}

export function identifier(name: string): SQL {
	return sql`${sql.identifier(name)}`;
}

export function fullName({ schema, name }: View): SQL {
	return schema === undefined ? identifier(name) : qualified(schema, name);
}

// A column with its table's name before it, as in "positions"."symbol"
export function qualified(table: string, column: string): SQL {
	return sql`${identifier(table)}.${identifier(column)}`;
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
