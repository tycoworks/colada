// The views an app reads
import { getColumns, type DrizzleTypeError, type IsNever } from "drizzle-orm";
import {
	getViewConfig,
	pgSchema,
	pgView,
	type AnyPgColumnBuilder,
	type AnyPgView,
	type PgColumn,
	type PgColumns,
} from "drizzle-orm/pg-core";

// Drizzle's type for a view that's already in the database
type Definition = AnyPgView<{ existing: true; selectedFields: PgColumns }>;

// A mark that's only in the types. Drizzle's type for a view doesn't say which columns are its key, so this says that
// view() has checked there is one.
declare const keyed: unique symbol;
interface HasKey {
	readonly [keyed]: true;
}

// A view that's already in the database, and has a key
export type View<D extends Definition = Definition> = D & HasKey;

// One row of a view, as an app's code gets it
export type Row<V extends View> = V["$inferSelect"];

type Columns = Record<string, AnyPgColumnBuilder>;

// The names of the columns marked with .primaryKey()
type PrimaryKeyKeys<C extends Columns> = {
	[Name in keyof C]: C[Name]["_"]["isPrimaryKey"] extends true ? Name : never;
}[keyof C];

// The same columns if there's a key among them, and an error for the compiler to show if not
type Keyed<C extends Columns> =
	IsNever<PrimaryKeyKeys<C>> extends true
		? DrizzleTypeError<"A view needs at least one column marked with .primaryKey()">
		: C;

// Describes a view by its name and columns. Its key is every column marked with .primaryKey().
export function view<C extends Columns>(name: string, columns: C & Keyed<C>) {
	return asView(pgView<string, C>(name, columns).existing());
}

// Names a schema in the database, to describe the views in it. A view on its own is in the schema the database looks in
// by default.
export function schema(schemaName: string) {
	const drizzleSchema = pgSchema(schemaName);
	return {
		view<C extends Columns>(name: string, columns: C & Keyed<C>) {
			return asView(drizzleSchema.view<string, C>(name, columns).existing());
		},
	};
}

function asView<D extends Definition>(definition: D): View<D> {
	return definition as View<D>;
}

// The key of a view that clients read. Throws if it isn't one column, which is all schema.yaml holds.
// TODO(new gateway): Remove this. It takes a key of several columns, and view() already checks that there's one.
export function keyOf(view: View): string {
	const keys = columnsOf(view).filter(({ primary }) => primary);
	if (keys.length !== 1) {
		throw new Error(
			`View '${nameOf(view)}' needs one column marked with .primaryKey(), whose value is different in every row`,
		);
	}
	return keys[0].name;
}

export function columnsOf(view: View): PgColumn[] {
	return Object.values(getColumns(view));
}

export function nameOf(view: View): string {
	return getViewConfig(view).name;
}
