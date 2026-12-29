// The views an app reads
import { getViewSelectedFields, is } from "drizzle-orm";
import { getViewConfig, PgColumn, type AnyPgView } from "drizzle-orm/pg-core";

// A view that's already in the database
export type View = AnyPgView<{ existing: true }>;

// One row of a view, as an app's code gets it
export type RowOf<V extends View> = V["$inferSelect"];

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
