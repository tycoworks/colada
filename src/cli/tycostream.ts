// tycostream's schema.yaml for the APIs an app exposes: the tables and views behind them, as sources,
// and each API's name, as api
import {
	getColumns,
	getTableName,
	getViewName,
	is,
	One,
	type AnyRelation,
	type AnyRelations,
} from "drizzle-orm";
import {
	getViewConfig,
	PgBigInt53,
	PgBigInt64,
	PgBigIntString,
	PgBoolean,
	PgEnumColumn,
	PgEnumObjectColumn,
	PgInteger,
	PgNumeric,
	PgNumericBigInt,
	PgNumericNumber,
	PgTable,
	PgText,
	PgTimestamp,
	PgTimestampString,
	PgView,
	type PgColumn,
} from "drizzle-orm/pg-core";
import { builtins, type TypeId } from "pg-types";
import { Document, YAMLSeq, type Scalar, type YAMLMap } from "yaml";
import type { App, Source } from "../core/index.ts";

// What tycostream serves an API as
enum OperationType {
	Query = "query",
	Subscription = "subscription",
}

// An API the app exposes: its name, its table or view, what tycostream serves it as, and that table
// or view's relations
interface Api {
	name: string;
	source: Source;
	serve: OperationType[];
	relations: AnyRelation[];
}

// A table or view in tycostream's sources: its primary key, its columns' types, and its foreign keys
interface YamlSourceConfig {
	primary_key: string;
	columns: Record<string, string>;
	foreign_keys?: Record<string, string>;
}

// An API in tycostream's api: its source, what it's served as, and the columns it renames
interface YamlApiConfig {
	source: string;
	serve: YAMLSeq<string>;
	columns?: Record<string, string>;
}

// The Postgres type of a column the SDK can describe, as pg-types gives its ID
function typeOf(column: PgColumn): TypeId | undefined {
	if (is(column, PgTimestamp) || is(column, PgTimestampString))
		return column.withTimezone ? builtins.TIMESTAMPTZ : builtins.TIMESTAMP;
	if (is(column, PgInteger)) return builtins.INT4;
	if (
		is(column, PgBigInt53) ||
		is(column, PgBigInt64) ||
		is(column, PgBigIntString)
	)
		return builtins.INT8;
	if (
		is(column, PgNumeric) ||
		is(column, PgNumericNumber) ||
		is(column, PgNumericBigInt)
	)
		return builtins.NUMERIC;
	if (is(column, PgText)) return builtins.TEXT;
	if (is(column, PgBoolean)) return builtins.BOOL;
	return undefined;
}

// Each type's name in Postgres's catalog, such as int4, which tycostream takes. pg-types gives it in
// capitals.
const names = new Map<TypeId, string>(
	(Object.entries(builtins) as [string, TypeId][]).map(([name, type]) => [
		type,
		name.toLowerCase(),
	]),
);

// A table or view's name in the database, and its columns
function describe(source: object): {
	name: string;
	columns: Record<string, PgColumn>;
} {
	if (is(source, PgTable))
		return { name: getTableName(source), columns: getColumns(source) };
	if (is(source, PgView))
		return {
			name: getViewName(source),
			columns: getViewConfig(source).selectedFields as Record<string, PgColumn>,
		};
	throw new Error("An API takes a Drizzle table or view");
}

// The relations among a module's exports, as Drizzle's defineRelations() gives them. Each entry holds a
// table or view and its relations.
export function relationsIn(exports: Record<string, unknown>): AnyRelations {
	const isEntry = (entry: unknown) =>
		typeof entry === "object" &&
		entry !== null &&
		"table" in entry &&
		"relations" in entry;
	return Object.assign(
		{},
		...Object.values(exports).filter(
			(value) =>
				typeof value === "object" &&
				value !== null &&
				Object.values(value).length > 0 &&
				Object.values(value).every(isEntry),
		),
	) as AnyRelations;
}

export function schema(app: App, relations: AnyRelations): string {
	const apis = exposedBy(app, relations);
	const document = new Document({
		enums: enumsOf(apis),
		sources: sourcesOf(apis),
		api: apiOf(apis),
	});
	return written(document);
}

// Each API the app exposes, with its table or view, what tycostream serves it as, a query, a
// subscription, or both, and the relations defineRelations() gives that table or view
function exposedBy(app: App, relations: AnyRelations): Api[] {
	const apis = new Map<string, Api>();
	const add = (section: Record<string, Source>, serve: OperationType) => {
		for (const [name, source] of Object.entries(section)) {
			const api = apis.get(name);
			if (api && api.source !== source)
				throw new Error(`${name} names two different tables or views`);
			apis.set(name, {
				name,
				source,
				serve: [...(api?.serve ?? []), serve],
				relations: Object.values(relations)
					.filter((entry) => entry.table === source)
					.flatMap((entry) => Object.values(entry.relations)),
			});
		}
	};
	add(app.queries, OperationType.Query);
	add(app.subscriptions, OperationType.Subscription);
	return [...apis.values()];
}

// Each Postgres enum an exposed column takes, with its values, if any
function enumsOf(apis: Api[]): Record<string, string[]> | undefined {
	const enums = new Map<string, string[]>();
	for (const { source } of apis)
		for (const column of Object.values(describe(source).columns))
			if (is(column, PgEnumColumn) || is(column, PgEnumObjectColumn))
				enums.set(column.enum.enumName, column.enumValues);
	return enums.size > 0 ? Object.fromEntries(enums) : undefined;
}

// Each table or view behind an API, with its primary key, its columns' types, and its foreign keys
function sourcesOf(apis: Api[]): Record<string, YamlSourceConfig> {
	const exposed = new Set<object>(apis.map(({ source }) => source));
	return Object.fromEntries(
		apis.map(({ source, relations }) => {
			const { name, columns } = describe(source);
			return [
				name,
				{
					primary_key: primaryKeyOf(name, columns),
					columns: columnTypesOf(name, columns),
					foreign_keys: foreignKeysOf(relations, exposed),
				},
			];
		}),
	);
}

// The name of a table or view's primary key, which tycostream needs to serve it
function primaryKeyOf(name: string, columns: Record<string, PgColumn>): string {
	const primary = Object.values(columns).find((column) => column.primary);
	if (!primary)
		throw new Error(
			`${name} has no primary key, which tycostream needs to serve it`,
		);
	return primary.name;
}

// Each column's type, by its name in the database: its enum's name, or its type's name in Postgres's
// catalog
function columnTypesOf(
	name: string,
	columns: Record<string, PgColumn>,
): Record<string, string> {
	return Object.fromEntries(
		Object.entries(columns).map(([key, column]) => {
			const id = typeOf(column);
			const type =
				is(column, PgEnumColumn) || is(column, PgEnumObjectColumn)
					? column.enum.enumName
					: id && names.get(id);
			if (!type)
				throw new Error(
					`${name}.${key} is ${column.getSQLType()}, which the SDK can't describe to tycostream yet`,
				);
			return [column.name, type];
		}),
	);
}

// Each relation to one row of another table or view, on one column, is a foreign key. It goes in only
// when that table or view is exposed too, since tycostream needs it as a source as well.
function foreignKeysOf(
	relations: AnyRelation[],
	exposed: Set<object>,
): Record<string, string> | undefined {
	const foreignKeys = relations
		.filter(
			(relation) =>
				is(relation, One) &&
				relation.sourceColumns.length === 1 &&
				exposed.has(relation.targetTable),
		)
		.map((relation): [string, string] => [
			(relation.sourceColumns[0]._.column as PgColumn).name,
			describe(relation.targetTable).name,
		]);
	return foreignKeys.length > 0 ? Object.fromEntries(foreignKeys) : undefined;
}

// Each API the app exposes, with its source, what it's served as, and the columns it renames
function apiOf(apis: Api[]): Record<string, YamlApiConfig> {
	return Object.fromEntries(
		apis.map(({ name, source, serve }) => {
			const { name: sourceName, columns } = describe(source);
			return [
				name,
				{
					source: sourceName,
					serve: oneLine(serve),
					columns: renamesOf(columns),
				},
			];
		}),
	);
}

// Each column whose name in the database isn't its key in Drizzle takes that key as its name in the
// API, if any does
function renamesOf(
	columns: Record<string, PgColumn>,
): Record<string, string> | undefined {
	const renamed = Object.entries(columns).filter(
		([key, column]) => key !== column.name,
	);
	return renamed.length > 0
		? Object.fromEntries(renamed.map(([key, column]) => [column.name, key]))
		: undefined;
}

// A list written on one line, as [query, subscription]
function oneLine(items: string[]): YAMLSeq<string> {
	const seq = new YAMLSeq<string>();
	seq.items = items;
	seq.flow = true;
	return seq;
}

// The file as text, with a comment saying where it comes from and a blank line between its parts
function written(document: Document): string {
	const parts = document.contents as YAMLMap<Scalar>;
	parts.commentBefore =
		" Written by `colada build`, from the APIs the app exposes. Don't edit it by hand.";
	for (const part of parts.items.slice(1)) part.key.spaceBefore = true;
	return document.toString({ flowCollectionPadding: false });
}
