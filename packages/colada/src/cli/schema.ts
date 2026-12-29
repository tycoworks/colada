// Writes schema.yaml, which tells the gateway what views the app reads
import {
	Operation,
	parseSchema,
	PostgresType,
	readViews,
} from "@tycoworks/colada-common";
import {
	getColumnTable,
	getTableName,
	getViewSelectedFields,
	is,
} from "drizzle-orm";
import {
	getTableConfig,
	getViewConfig,
	PgColumn,
	PgEnumColumn,
	PgEnumObjectColumn,
	type PgTable,
} from "drizzle-orm/pg-core";
import { stringify } from "yaml";
import type { View } from "../core/app.ts";

// The types whose names in SQL, which Drizzle uses, aren't their names in Postgres's catalog
const CATALOG_NAMES = new Map<string, PostgresType>([
	["smallint", PostgresType.Int2],
	["integer", PostgresType.Int4],
	["bigint", PostgresType.Int8],
	["real", PostgresType.Float4],
	["double precision", PostgresType.Float8],
	["char", PostgresType.Bpchar],
	["boolean", PostgresType.Bool],
	["timestamp with time zone", PostgresType.Timestamptz],
]);
// A type's length or precision, such as the (10, 2) of numeric(10, 2)
const PRECISION = / ?\([^)]*\)/;

// The views clients can read each way, under the names they read them by
export interface Views {
	queries: Record<string, View>;
	subscriptions: Record<string, View>;
}

// Throws if a view has a mistake
export function writeSchema(views: Views): string {
	checkViewNames(views);
	const schema = stringify({
		enums: enums(views),
		// The views in the database
		sources: sources(views),
		// The names clients read them by
		api: names(views),
	});
	// Reads the file as the gateway does, so one that it can't read stops the build
	readViews(parseSchema(schema, "schema.yaml"));
	return schema;
}

// The values of each enum the views use, lowest first
function enums(views: Views) {
	const columns = allOf(views)
		.flatMap((view) => columnsOf(view))
		.filter(
			(column) => is(column, PgEnumColumn) || is(column, PgEnumObjectColumn),
		);
	return Object.fromEntries(
		columns.map((column) => [column.enum.enumName, column.enum.enumValues]),
	);
}

// Every view is listed by its name, so two can't share one, even in different schemas
function checkViewNames(views: Views): void {
	const names = [...new Set(allOf(views))].map(nameOf);
	const repeated = names.find((name, index) => names.indexOf(name) < index);
	if (repeated !== undefined) {
		throw new Error(`Two views are called '${repeated}'`);
	}
}

function sources(views: Views) {
	return Object.fromEntries(
		allOf(views).map((view) => [
			nameOf(view),
			{
				schema: getViewConfig(view).schema,
				primary_key: keyOf(view),
				columns: columnTypes(view),
				foreign_keys: foreignKeysOf(view),
			},
		]),
	);
}

function allOf({ queries, subscriptions }: Views): View[] {
	return [...Object.values(queries), ...Object.values(subscriptions)];
}

function names(views: Views) {
	const named = Object.entries({ ...views.subscriptions, ...views.queries });
	return Object.fromEntries(
		named.map(([name, view]) => [
			name,
			{ source: nameOf(view), serve: operationsOf(name, views) },
		]),
	);
}

// The ways clients can read a name
function operationsOf(
	name: string,
	{ queries, subscriptions }: Views,
): Operation[] {
	const served = {
		[Operation.Query]: queries,
		[Operation.Subscription]: subscriptions,
	};
	return Object.values(Operation).filter((operation) =>
		Object.hasOwn(served[operation], name),
	);
}

function columnTypes(view: View) {
	return Object.fromEntries(
		columnsOf(view).map((column) => [column.name, typeOf(column)]),
	);
}

// Drizzle gives a list the type of what's in it, and how many dimensions it has
function typeOf(column: PgColumn): string {
	const name = column.getSQLType().replace(PRECISION, "");
	return `${CATALOG_NAMES.get(name) ?? name}${"[]".repeat(column.dimensions)}`;
}

function keyOf(view: View): string {
	const keys = columnsOf(view).filter(({ primary }) => primary);
	if (keys.length !== 1) {
		throw new Error(
			`View '${nameOf(view)}' needs one column marked with .primaryKey(), whose value is different in every row`,
		);
	}
	return keys[0].name;
}

// The column of another view that each column marked with .references() points to
function foreignKeysOf(view: View) {
	// Drizzle keeps them on the table that all of a view's columns share
	const table = getColumnTable<PgTable>(columnsOf(view)[0]);
	return Object.fromEntries(
		getTableConfig(table).foreignKeys.map((foreignKey) => {
			const { columns, foreignColumns, foreignTable } = foreignKey.reference();
			const [column] = columns;
			const [referenced] = foreignColumns;
			const source = getTableName(foreignTable);
			// Postgres has the same rule, so that a reference finds one row at most
			if (!referenced.primary && !referenced.isUnique) {
				throw new Error(
					`Column '${column.name}' of view '${nameOf(view)}' references '${referenced.name}' of '${source}', which needs .primaryKey() or .unique()`,
				);
			}
			return [column.name, { source, column: referenced.name }];
		}),
	);
}

// Every field is a column, since only a view with its own SQL can hold anything else
function columnsOf(view: View): PgColumn[] {
	return Object.values(getViewSelectedFields(view)).filter((field) =>
		is(field, PgColumn),
	);
}

function nameOf(view: View): string {
	return getViewConfig(view).name;
}
