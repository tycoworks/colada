// What a request selects of a source, whether it's a query or a subscription
import type { JsonObject } from "@bufbuild/protobuf";
import { collectSubFields } from "@graphql-tools/utils";
import type { Direction } from "@tycoworks/colada-common";
import {
	assertObjectType,
	type FieldNode,
	type GraphQLResolveInfo,
} from "graphql";
import type { Source } from "../config/types.ts";
import type { Row, Request } from "../connector.ts";

// What a request can ask of a source's rows, besides its fields
export const Argument = {
	Where: "where",
	OrderBy: "order_by",
	Limit: "limit",
	Offset: "offset",
} as const;

// GraphQL has checked them against the schema. It lets any of them be null, which is the same as leaving it out.
export interface Arguments {
	// What a row has to match
	[Argument.Where]?: JsonObject | null;
	// The columns to sort by, in turn, each in an object of its own
	[Argument.OrderBy]?: Record<string, Direction>[] | null;
	[Argument.Limit]?: number | null;
	[Argument.Offset]?: number | null;
}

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
				columns,
				...toConnectorArguments(args),
			},
		},
		toObject: (row) =>
			Object.fromEntries(columns.map((name, at) => [name, row[at]])),
	};
}

function selectedColumns(
	source: Source,
	info: GraphQLResolveInfo,
	fields: readonly FieldNode[],
): string[] {
	const selected = subfields(info, source.name, fields);
	const names = new Set(selected.map((field) => field.name.value));
	names.delete(source.key.name);
	const others = [...source.columns.keys()].filter((name) => names.has(name));
	return [source.key.name, ...others];
}

// The arguments as the connector takes them
function toConnectorArguments(args: Arguments) {
	const sorts = args[Argument.OrderBy] ?? [];
	return {
		where: args[Argument.Where] ?? undefined,
		orderBy: sorts
			.flatMap((sort) => Object.entries(sort))
			.map(([column, direction]) => ({ column, direction })),
		limit: args[Argument.Limit] ?? undefined,
		offset: args[Argument.Offset] ?? undefined,
	};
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
