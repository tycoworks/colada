// The views an app reads
import type { DrizzleTypeError, IsNever } from "drizzle-orm";
import {
	pgSchema,
	pgView,
	type AnyPgColumnBuilder,
	type AnyPgView,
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

/** A view that's already in the database, and has a key */
export type View<D extends Definition = Definition> = D & HasKey;

/** One row of a view */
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

/**
 * Describes a view that's already in the database, by its name and columns. Mark each column of its key with
 * .primaryKey().
 */
export function view<C extends Columns>(name: string, columns: C & Keyed<C>) {
	return asView(pgView<string, C>(name, columns).existing());
}

/**
 * Names a schema in the database, to describe the views in it. A view on its own is in the database's default schema.
 */
export function schema(schemaName: string) {
	const drizzleSchema = pgSchema(schemaName);
	return {
		/** Describes a view in this schema */
		view<C extends Columns>(name: string, columns: C & Keyed<C>) {
			return asView(drizzleSchema.view<string, C>(name, columns).existing());
		},
	};
}

function asView<D extends Definition>(definition: D): View<D> {
	return definition as View<D>;
}
