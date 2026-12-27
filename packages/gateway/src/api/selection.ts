// What a request selects of a source, whether it's a query or a subscription
import { collectSubFields } from "@graphql-tools/utils";
import type { Column } from "@tycoworks/colada-common";
import {
	assertObjectType,
	getArgumentValues,
	GraphQLError,
	type FieldNode,
	type GraphQLResolveInfo,
} from "graphql";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import type { Source } from "../config/types.ts";
import { toLists, type Lists } from "../sql/lists.ts";
import type { Related, SelectionSet } from "../sql/select.ts";
import type { Arguments } from "./arguments.ts";

// The fields are the ones in the request that hold the source's columns
export function selectedLists(
	source: Source,
	args: Arguments,
	info: GraphQLResolveInfo,
	fields: readonly FieldNode[],
): Lists {
	return toLists(source, selectionSetOf(source, info, fields), args);
}

function selectionSetOf(
	source: Source,
	info: GraphQLResolveInfo,
	fields: readonly FieldNode[],
): SelectionSet {
	const selected = subfields(info, source.name, fields);
	return {
		columns: selectedColumns(source, selected),
		related: selectedRelated(source, info, selected),
	};
}

// The key is always the first, whether or not it's selected, since it tells rows apart
function selectedColumns(source: Source, fields: FieldNode[]): Column[] {
	const names = new Set(fields.map((field) => field.name.value));
	names.delete(source.key.name);
	const others = [...source.columns.values()].filter(({ name }) =>
		names.has(name),
	);
	return [source.key, ...others];
}

function selectedRelated(
	{ name: holder, relationships }: Source,
	info: GraphQLResolveInfo,
	fields: FieldNode[],
): Related[] {
	return [...relationships].flatMap(([name, relationship]) => {
		const named = fields.filter((field) => field.name.value === name);
		const { source } = relationship;
		if (named.length === 0) {
			return [];
		}
		const args = argumentValues(holder, name, info, named);
		const selection = selectionSetOf(source, info, named);
		return [{ name, relationship, args, selection }];
	});
}

// What the request asks of a list. It can ask for the same one twice, but only gets it once.
function argumentValues(
	type: string,
	name: string,
	info: GraphQLResolveInfo,
	fields: FieldNode[],
): Arguments {
	const field = assertObjectType(info.schema.getType(type)).getFields()[name];
	assert(field);
	const [args, ...others] = fields.map((node) =>
		getArgumentValues(field, node, info.variableValues),
	);
	if (others.some((other) => !isDeepStrictEqual(other, args))) {
		throw new GraphQLError(
			`'${type}' can't have '${name}' twice with different arguments`,
		);
	}
	return args;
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
