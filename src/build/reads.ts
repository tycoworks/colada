// tycostream's schema.yaml for an app's reads: the tables and views they read, by their bindings, as
// sources, and each read's name, as api
import { toSnakeCase } from "drizzle-orm/casing";
import type { PgColumn } from "drizzle-orm/pg-core";
import { Document, type Scalar, type YAMLMap } from "yaml";
import type { App } from "../core/app.ts";
import { type Shape, shapeOf } from "../core/sources.ts";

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

// A column's name in the database. A column with no name of its own takes its key's.
function nameOf(column: PgColumn): string {
	return column.keyAsName ? toSnakeCase(column.name) : column.name;
}

export function schema(app: App): string {
	const reads = Object.entries(app).flatMap(([name, operation]) =>
		"read" in operation ? [[name, shapeOf(operation.read)] as const] : [],
	);
	const read = new Set<Shape>(reads.map(([, shape]) => shape));
	const enums: Record<string, string[]> = {};
	const sources: Record<string, object> = {};
	for (const { name, columns, references } of read) {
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
			columnTypes[nameOf(column)] = type;
		}
		// A foreign key goes in only when the table or view it refers to is read too, since tycostream needs
		// that as a source as well
		const foreignKeys = Object.entries(references)
			.map(
				([key, target]) => [nameOf(columns[key]), shapeOf(target())] as const,
			)
			.filter(([, target]) => read.has(target))
			.map(([column, target]) => [column, target.name] as const);
		sources[name] = {
			primary_key: nameOf(primary),
			columns: columnTypes,
			...(foreignKeys.length
				? { foreign_keys: Object.fromEntries(foreignKeys) }
				: {}),
		};
	}
	const api = Object.fromEntries(
		reads.map(([name, { name: source }]) => [name, source]),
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
