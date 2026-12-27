// Writes the app's GraphQL schema, in GraphQL's own language
import { Operation, type Column, type View } from "@tycoworks/colada-common";
import {
	GraphQLBoolean,
	isInputObjectType,
	type GraphQLNamedType,
} from "graphql";
import { columnsOf, servedWith } from "../config/sources.ts";
import type { Source } from "../config/types.ts";
import {
	Direction,
	Logic,
	Operator,
	operatorsOf,
} from "../database/arguments.ts";
import { Argument } from "./arguments.ts";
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
const DIRECTION = "order_by";
// How the names of a filter's types end
const COMPARISON = "_comparison_exp";
const FILTER = "_bool_exp";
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

		# The ways to compare each type of column
		${comparisonTypes(sources)}

		# What each source's rows can be filtered by
		${filterTypes(sources)}

		# Which way a column sorts, and where its nulls go
		enum ${DIRECTION} { ${Object.values(Direction).join(" ")} }

		# The columns each source can sort by
		${orderTypes(sources)}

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

function comparisonTypes(sources: Source[]): string {
	const types = columnsOf(sources).map((column) => {
		const type = typeName(column);
		const fields = operatorsOf(column).map(
			(operator) => `${operator}: ${givenType(operator, type)}`,
		);
		return `input ${comparisonTypeName(type)} { ${lines(fields)} }`;
	});
	// Columns can share a type
	return lines([...new Set(types)]);
}

// The type of what a client compares a column with, from the column's own
function givenType(operator: Operator, type: string): string {
	switch (operator) {
		case Operator.In:
		case Operator.Nin:
			return `[${type}!]`;
		case Operator.IsNull:
			return GraphQLBoolean.name;
		default:
			return type;
	}
}

function comparisonTypeName(type: string): string {
	return `${type}${COMPARISON}`;
}

function filterTypes(sources: Source[]): string {
	return lines(
		sources.map(({ name, view }) => {
			const filter = filterTypeName(name);
			const comparisons = [...view.columns.values()].map(
				(column) => `${column.name}: ${comparisonTypeName(typeName(column))}`,
			);
			return `input ${filter} {
				${lines(comparisons)}
				${Logic.And}: [${filter}!]
				${Logic.Or}: [${filter}!]
				${Logic.Not}: ${filter}
			}`;
		}),
	);
}

function filterTypeName(source: string): string {
	return `${source}${FILTER}`;
}

// Whether it's a filter, or a part of one
export function isFilterType(type?: GraphQLNamedType): boolean {
	return (
		isInputObjectType(type) &&
		(type.name.endsWith(FILTER) || type.name.endsWith(COMPARISON))
	);
}

// Each one takes a single column, since GraphQL wouldn't keep the order of several
function orderTypes(sources: Source[]): string {
	return lines(
		sources.map(({ name, view }) => {
			const fields = [...view.columns.keys()].map(
				(column) => `${column}: ${DIRECTION}`,
			);
			return `input ${orderTypeName(name)} @oneOf { ${lines(fields)} }`;
		}),
	);
}

function orderTypeName(source: string): string {
	return `${source}_order_by`;
}

function rowFields(source: Source): string {
	return lines([
		...columnFields(source.view),
		...relatedFields(source),
		...listFields(source, (name) => name),
	]);
}

// Any column can be null but the key
function columnFields({ key, columns }: View): string[] {
	return [...columns.values()].map((column) => {
		const required = column.name === key.name ? "!" : "";
		return `${column.name}: ${typeName(column)}${required}`;
	});
}

// The row of another source that matches this one, or null if none does
function relatedFields({ relationships }: Source): string[] {
	return [...relationships]
		.filter(([, { many }]) => !many)
		.map(([name, { source }]) => `${name}: ${source.name}`);
}

// The rows of another source that match this one, with something of a type for each
function listFields(
	{ relationships }: Source,
	typeOf: (source: string) => string,
): string[] {
	return [...relationships]
		.filter(([, { many }]) => many)
		.map(([name, { source }]) =>
			listField(name, source.name, typeOf(source.name)),
		);
}

// A list with something of the type for each of a source's rows
function listField(name: string, source: string, type: string): string {
	return `${name}(${argumentsOf(source)}): [${type}!]!`;
}

// A deleted row has no data, and neither does one that only had changes in its lists
function updateTypes(sources: Source[]): string {
	return lines(
		sources.map(
			(source) => `type ${updateTypeName(source.name)} {
				${UpdateField.Operation}: ${ROW_OPERATION}!
				${UpdateField.Key}: ${typeName(source.view.key)}!
				${UpdateField.Data}: ${source.name}
				${lines(listFields(source, updateTypeName))}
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
	const fields = servedWith(operation, sources).map(({ name }) =>
		listField(name, name, typeOf(name)),
	);
	return fields.length > 0
		? `type ${ROOT_TYPES[operation]} { ${lines(fields)} }`
		: "";
}

function argumentsOf(source: string): string {
	return lines([
		`${Argument.Where}: ${filterTypeName(source)}`,
		`${Argument.OrderBy}: [${orderTypeName(source)}!]`,
		`${Argument.Limit}: Int`,
		`${Argument.Offset}: Int`,
	]);
}

function lines(texts: string[]): string {
	return texts.join("\n");
}
