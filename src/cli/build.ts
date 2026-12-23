// tycostream's schema.yaml for an app's reads: the tables and views they read, as sources, and each
// read's name, as api
import {
	getColumns,
	getTableName,
	getViewName,
	is,
	One,
	type AnyRelations,
} from "drizzle-orm";
import {
	getViewConfig,
	PgTable,
	PgView,
	type PgColumn,
} from "drizzle-orm/pg-core";
import { Document, type Scalar, type YAMLMap } from "yaml";
import type { App } from "../core/index.ts";

// A Postgres enum, as a column of that enum carries it
interface Enum {
	enumName: string;
	enumValues: string[];
}

// Postgres's catalog names for the column types the SDK can describe, which tycostream takes
const types: Record<string, string> = {
	integer: "int4",
	bigint: "int8",
	numeric: "numeric",
	text: "text",
	timestamp: "timestamp",
	boolean: "bool",
};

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
	throw new Error("A read takes a Drizzle table or view");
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
	// Each read's table or view, and the relations defineRelations() gives it
	const reads = Object.entries(app.exposed).flatMap(([name, operation]) =>
		"read" in operation
			? [
					{
						name,
						source: operation.read,
						relations: Object.values(relations)
							.filter((entry) => entry.table === operation.read)
							.flatMap((entry) => Object.values(entry.relations)),
					},
				]
			: [],
	);
	const read = new Set<object>(reads.map(({ source }) => source));
	const enums: Record<string, string[]> = {};
	const sources: Record<string, object> = {};
	for (const { source, relations: links } of reads) {
		const { name, columns } = describe(source);
		const primary = Object.values(columns).find((column) => column.primary);
		if (!primary)
			throw new Error(
				`${name} has no primary key, which tycostream needs to serve it`,
			);
		const columnTypes: Record<string, string> = {};
		for (const [key, column] of Object.entries(columns)) {
			const enumeration = (column as PgColumn & { enum?: Enum }).enum;
			if (enumeration) enums[enumeration.enumName] = enumeration.enumValues;
			const type = enumeration?.enumName ?? types[column.getSQLType()];
			if (!type)
				throw new Error(
					`${name}.${key} is ${column.getSQLType()}, which the SDK can't describe to tycostream yet`,
				);
			columnTypes[column.name] = type;
		}
		// Each relation to one row of another table or view, on one column, is a foreign key. It goes in only
		// when that table or view is read too, since tycostream needs it as a source as well.
		const foreignKeys = links
			.filter(
				(relation) =>
					is(relation, One) &&
					relation.sourceColumns.length === 1 &&
					read.has(relation.targetTable),
			)
			.map(
				(relation) =>
					[
						(relation.sourceColumns[0]._.column as PgColumn).name,
						describe(relation.targetTable).name,
					] as const,
			);
		sources[name] = {
			primary_key: primary.name,
			columns: columnTypes,
			...(foreignKeys.length
				? { foreign_keys: Object.fromEntries(foreignKeys) }
				: {}),
		};
	}
	const api = Object.fromEntries(
		reads.map(({ name, source }) => [name, describe(source).name]),
	);
	const document = new Document({
		...(Object.keys(enums).length ? { enums } : {}),
		sources,
		api,
	});
	const parts = document.contents as YAMLMap<Scalar>;
	parts.commentBefore =
		" Written by `colada build`, from the reads the app names. Don't edit it by hand.";
	// A blank line between the file's parts
	for (const part of parts.items.slice(1)) part.key.spaceBefore = true;
	return document.toString();
}
