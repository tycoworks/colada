// Writes the app's GraphQL schema, in GraphQL's own language
import { columnsOf, servedWith } from "../config/sources.ts";
import { Operation, type Column, type Source } from "../config/types.ts";
import { SCALARS, customScalars } from "./scalars.ts";

// The type that holds each operation's fields
export const ROOT_TYPES: Record<Operation, string> = {
	[Operation.Query]: "Query",
	[Operation.Subscription]: "Subscription",
};

// The fields of an update, which is one row's change
export const UpdateField = {
	Operation: "operation",
	Key: "key",
	Data: "data",
} as const;

export const RowOperation = {
	Insert: "INSERT",
	Update: "UPDATE",
	Delete: "DELETE",
} as const;
export type RowOperation = (typeof RowOperation)[keyof typeof RowOperation];

const ROW_OPERATION = "row_operation";
// GraphQL needs at least one query, even when the app has none
const NO_QUERIES = `type ${ROOT_TYPES[Operation.Query]} { no_queries_available: String }`;

export function generateSchema(sources: Source[]): string {
	return `
		# Types that Postgres has and GraphQL doesn't
		${scalarTypes(sources)}

		# The app's enums
		${enumTypes(sources)}

		# What happened to a row
		enum ${ROW_OPERATION} { ${Object.values(RowOperation).join(" ")} }

		# A row of each source
		${rowTypes(sources)}

		# A change to a row of each source
		${updateTypes(sources)}

		# Each source's rows, as they are now
		${rootType(Operation.Query, sources, (source) => source) || NO_QUERIES}

		# Each source's rows, then every change to them, with the changes made at one time in one list
		${rootType(Operation.Subscription, sources, updateTypeName)}
	`;
}

function scalarTypes(sources: Source[]): string {
	return lines(customScalars(sources).map(({ name }) => `scalar ${name}`));
}

function enumTypes(sources: Source[]): string {
	const types = columnsOf(sources)
		.flatMap((column) => column.enum ?? [])
		.map(({ name, values }) => `enum ${name} { ${values.join(" ")} }`);
	// Columns can share an enum
	return lines([...new Set(types)]);
}

function rowTypes(sources: Source[]): string {
	return lines(
		sources.map(
			(source) => `type ${source.name} {
				${rowFields(source)}
			}`,
		),
	);
}

// Any column can be null but the key
function rowFields({ key, columns }: Source): string {
	return lines(
		[...columns.values()].map((column) => {
			const required = column.name === key.name ? "!" : "";
			return `${column.name}: ${typeName(column)}${required}`;
		}),
	);
}

// A deleted row has no data
function updateTypes(sources: Source[]): string {
	return lines(
		sources.map(
			({ name, key }) => `type ${updateTypeName(name)} {
				${UpdateField.Operation}: ${ROW_OPERATION}!
				${UpdateField.Key}: ${typeName(key)}!
				${UpdateField.Data}: ${name}
			}`,
		),
	);
}

export function updateTypeName(source: string): string {
	return `${source}_update`;
}

function typeName(column: Column): string {
	return column.enum?.name ?? SCALARS[column.type].name;
}

// An operation's type, with a list for each source that serves it, or nothing if none do
function rootType(
	operation: Operation,
	sources: Source[],
	typeOf: (source: string) => string,
): string {
	const fields = servedWith(operation, sources).map(
		({ name }) => `${name}: [${typeOf(name)}!]!`,
	);
	return fields.length > 0
		? `type ${ROOT_TYPES[operation]} { ${lines(fields)} }`
		: "";
}

function lines(texts: string[]): string {
	return texts.join("\n");
}
