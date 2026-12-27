// Writes schema.yaml, which tells the services what views the app reads
import {
	Operation,
	parseSchema,
	PostgresType,
	readViews,
} from "@tycoworks/colada-common";
import { getViewSelectedFields, is } from "drizzle-orm";
import { getViewConfig, PgColumn, type PgView } from "drizzle-orm/pg-core";
import { stringify } from "yaml";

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
	queries: Record<string, PgView>;
	subscriptions: Record<string, PgView>;
}

// Throws if a view has a mistake
export function writeSchema(views: Views): string {
	const schema = stringify({
		// The views in the database
		sources: sources(views),
		// The names clients read them by
		api: names(views),
	});
	// Reads it as the services do, so what would stop them stops the build
	readViews(parseSchema(schema, "schema.yaml"));
	return schema;
}

function sources({ queries, subscriptions }: Views) {
	const views = [...Object.values(queries), ...Object.values(subscriptions)];
	return Object.fromEntries(
		views.map((view) => [
			nameOf(view),
			{ primary_key: keyOf(view), columns: columnTypes(view) },
		]),
	);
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

function columnTypes(view: PgView) {
	return Object.fromEntries(
		columnsOf(view).map((column) => [column.name, typeOf(column)]),
	);
}

// Drizzle gives a list the type of what's in it, and how many dimensions it has
function typeOf(column: PgColumn): string {
	const name = column.getSQLType().replace(PRECISION, "");
	return `${CATALOG_NAMES.get(name) ?? name}${"[]".repeat(column.dimensions)}`;
}

function keyOf(view: PgView): string {
	const keys = columnsOf(view).filter(({ primary }) => primary);
	if (keys.length !== 1) {
		throw new Error(
			`View '${nameOf(view)}' needs one column marked with .primaryKey(), whose value is different in every row`,
		);
	}
	return keys[0].name;
}

// Every field is a column, since only a view with its own SQL can hold anything else
function columnsOf(view: PgView): PgColumn[] {
	return Object.values(getViewSelectedFields(view)).filter((field) =>
		is(field, PgColumn),
	);
}

function nameOf(view: PgView): string {
	return getViewConfig(view).name;
}
