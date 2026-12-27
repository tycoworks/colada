// What a request selects of a source, whether it's a query or a subscription
import { collectSubFields } from "@graphql-tools/utils";
import type { Column } from "@tycoworks/colada-common";
import {
	assertObjectType,
	type FieldNode,
	type GraphQLResolveInfo,
} from "graphql";
import type { Source } from "../config/types.ts";
import type { Row, Statement } from "../connector.ts";
import { selectRows, type Related, type RowFields } from "../sql/select.ts";
import type { Arguments } from "./arguments.ts";

export interface Selection {
	statement: Statement;
	// Turns a row that the statement gives into an object, by the columns' names, with its related rows inside
	toObject: (row: Row) => RowObject;
}

type RowObject = Record<string, unknown>;

// The key is always the first column, whether or not it's selected, since it tells rows apart
export const KEY = 0;

// The fields are the ones in the request that hold the source's columns
export function select(
	source: Source,
	args: Arguments,
	info: GraphQLResolveInfo,
	fields: readonly FieldNode[],
): Selection {
	const rowFields = rowFieldsOf(source, info, fields);
	return {
		statement: selectRows(source, rowFields, args),
		toObject: (row) => toObject(rowFields, row.values()),
	};
}

function rowFieldsOf(
	source: Source,
	info: GraphQLResolveInfo,
	fields: readonly FieldNode[],
): RowFields {
	const selected = subfields(info, source.name, fields);
	return {
		columns: selectedColumns(source, selected),
		related: selectedRelated(source, info, selected),
	};
}

function selectedColumns(source: Source, fields: FieldNode[]): Column[] {
	const names = new Set(fields.map((field) => field.name.value));
	names.delete(source.key.name);
	const others = [...source.columns.values()].filter(({ name }) =>
		names.has(name),
	);
	return [source.key, ...others];
}

function selectedRelated(
	{ relationships }: Source,
	info: GraphQLResolveInfo,
	fields: FieldNode[],
): Related[] {
	return [...relationships].flatMap(([name, relationship]) => {
		const named = fields.filter((field) => field.name.value === name);
		const { source } = relationship;
		return named.length > 0
			? [{ name, relationship, fields: rowFieldsOf(source, info, named) }]
			: [];
	});
}

// Takes the values in the order that selectRows gives them
function toObject(
	{ columns, related }: RowFields,
	values: ArrayIterator<unknown>,
): RowObject {
	const object: RowObject = Object.fromEntries(
		columns.map(({ name }) => [name, values.next().value]),
	);
	for (const { name, relationship, fields } of related) {
		const relatedRow = toObject(fields, values);
		// Every row has a key, so no key means that none matched
		const key = relatedRow[relationship.source.key.name];
		object[name] = key === null ? null : relatedRow;
	}
	return object;
}

// What the given fields, which are all of the type, select within it
export function subfields(
	info: GraphQLResolveInfo,
	type: string,
	fields: readonly FieldNode[],
): FieldNode[] {
	const selected = collectSubFields(
		info.schema,
		info.fragments,
		info.variableValues,
		assertObjectType(info.schema.getType(type)),
		[...fields],
	);
	return [...selected.fields.values()].flat();
}
