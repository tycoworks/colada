// The views an app reads, from schema.yaml
import type { Schema } from "./schema.ts";

// A table or view in the database. We call either one a view.
export interface View {
	schema?: string;
	name: string;
	key: Column;
	columns: Map<string, Column>;
}

export interface Column {
	name: string;
	type: PostgresType;
	// Its enum, if it has one. The view holds its values as text.
	enum?: Enum;
}

export interface Enum {
	name: string;
	// Lowest first
	values: string[];
}

// The types a column can have, by their names in Postgres's catalog
export const PostgresType = {
	Int2: "int2",
	Int4: "int4",
	Int8: "int8",
	Float4: "float4",
	Float8: "float8",
	Numeric: "numeric",
	Text: "text",
	Varchar: "varchar",
	Bpchar: "bpchar",
	Bool: "bool",
	Uuid: "uuid",
	Timestamp: "timestamp",
	Timestamptz: "timestamptz",
	Date: "date",
	Time: "time",
	Interval: "interval",
	Json: "json",
	Jsonb: "jsonb",
	Bytea: "bytea",
} as const;
export type PostgresType = (typeof PostgresType)[keyof typeof PostgresType];

// Every view in the file. Throws if one has a mistake.
export function readViews(schema: Schema): Map<string, View> {
	checkForeignKeys(schema);
	const views = new Map<string, View>();
	for (const [name, source] of schema.sources) {
		const { primary_key, columns: types } = source;
		const columns = readColumns(name, types, schema.enums);
		const key = lookup(
			columns,
			primary_key,
			`Source '${name}' has unknown column '${primary_key}' as its primary key`,
		);
		views.set(name, { schema: source.schema, name, key, columns });
	}
	return views;
}

function checkForeignKeys({ sources: views }: Schema): void {
	for (const [view, { columns, foreign_keys }] of views) {
		const use = `Source '${view}' has a foreign key`;
		for (const [column, referenced] of foreign_keys) {
			lookup(columns, column, `${use} on unknown column '${column}'`);
			const { columns: others } = lookup(
				views,
				referenced.source,
				`${use} to unknown source '${referenced.source}'`,
			);
			lookup(
				others,
				referenced.column,
				`${use} to unknown column '${referenced.column}' of source '${referenced.source}'`,
			);
		}
	}
}

function readColumns(
	view: string,
	types: Map<string, string>,
	enums: Map<string, string[]>,
): Map<string, Column> {
	const columns = new Map<string, Column>();
	for (const [name, typeName] of types) {
		const values = enums.get(typeName);
		columns.set(name, {
			name,
			type: values ? PostgresType.Text : readType(typeName, name, view),
			enum: values && { name: typeName, values },
		});
	}
	return columns;
}

function readType(name: string, column: string, view: string): PostgresType {
	const types = Object.values(PostgresType);
	const type = types.find((type) => type === name);
	if (type === undefined) {
		throw new Error(
			`Column '${column}' of source '${view}' has unknown type '${name}'. It can be one of the file's enums, or ${types.join(", ")}`,
		);
	}
	return type;
}

// The entry with a name, or an error that says what's wrong without it
export function lookup<T>(
	entries: Map<string, T>,
	name: string,
	problem: string,
): T {
	const entry = entries.get(name);
	if (entry === undefined) {
		throw new Error(problem);
	}
	return entry;
}
