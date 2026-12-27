// What a request selects of a source, whether it's a query or a subscription
import { collectSubFields } from "@graphql-tools/utils";
import {
	assertObjectType,
	type FieldNode,
	type GraphQLResolveInfo,
} from "graphql";
import type { Column, Source } from "../config/types.ts";
import type { Row, Request } from "../connector.ts";
import { toViewNames, type Arguments } from "./arguments.ts";

export interface Selection {
	request: Request;
	// Turns a row that the request gives into an object, by the columns' names
	toObject: (row: Row) => Record<string, unknown>;
}

// The key is always the first column, whether or not it's selected, since it tells rows apart
export const KEY = 0;

// The fields are the ones in the request that hold the source's columns
export function select(
	source: Source,
	args: Arguments,
	info: GraphQLResolveInfo,
	fields: readonly FieldNode[],
): Selection {
	const columns = selectedColumns(source, info, fields);
	return {
		request: {
			from: source.view,
			selection: {
				columns: columns.map(({ from }) => from),
				...toViewNames(source, args),
			},
		},
		toObject: (row) =>
			Object.fromEntries(columns.map(({ name }, at) => [name, row[at]])),
	};
}

function selectedColumns(
	source: Source,
	info: GraphQLResolveInfo,
	fields: readonly FieldNode[],
): Column[] {
	const selected = subfields(info, source.name, fields);
	const names = new Set(selected.map((field) => field.name.value));
	names.delete(source.key.name);
	const others = [...source.columns.values()].filter(({ name }) =>
		names.has(name),
	);
	return [source.key, ...others];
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
