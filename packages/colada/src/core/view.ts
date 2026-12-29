// What Drizzle knows about a view
import { getViewSelectedFields, is } from "drizzle-orm";
import { getViewConfig, PgColumn } from "drizzle-orm/pg-core";
import type { View } from "./app.ts";

// Throws if the view has no key, or more than one
export function keyOf(view: View): string {
	const keys = columnsOf(view).filter(({ primary }) => primary);
	if (keys.length !== 1) {
		throw new Error(
			`View '${nameOf(view)}' needs one column marked with .primaryKey(), whose value is different in every row`,
		);
	}
	return keys[0].name;
}

// Every field is a column, since only a view with its own SQL can hold anything else
export function columnsOf(view: View): PgColumn[] {
	return Object.values(getViewSelectedFields(view)).filter((field) =>
		is(field, PgColumn),
	);
}

export function nameOf(view: View): string {
	return getViewConfig(view).name;
}
