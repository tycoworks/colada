// What a request selects of a source, whether it's a query or a subscription
import { collectSubFields } from "@graphql-tools/utils";
import type { Column, View } from "@tycoworks/colada-common";
import {
	assertObjectType,
	getArgumentValues,
	GraphQLError,
	type FieldNode,
	type GraphQLResolveInfo,
} from "graphql";
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import type { Relationship, Source } from "../config/types.ts";
import type { Arguments } from "../database/arguments.ts";
import { toLists, type Lists } from "../nesting/lists.ts";
import type { Related, Selection } from "../nesting/selection.ts";
import { UpdateField } from "../nesting/tree.ts";
import { toArguments, type ArgumentValues } from "./arguments.ts";
import { updateTypeName } from "./schema.ts";

export function queriedLists(
	source: Source,
	args: ArgumentValues,
	info: GraphQLResolveInfo,
): Lists {
	return toLists(
		source,
		selectionInRows(source, toArguments(args), info, info.fieldNodes),
	);
}

export function subscribedLists(
	source: Source,
	args: ArgumentValues,
	info: GraphQLResolveInfo,
): Lists {
	return toLists(
		source,
		selectionInUpdates(source, toArguments(args), info, info.fieldNodes),
	);
}

// What the given fields, which give rows of the source, select in each. The arguments say which of the rows.
function selectionInRows(
	source: Source,
	args: Arguments,
	info: GraphQLResolveInfo,
	fields: readonly FieldNode[],
): Selection {
	const { name, view, relationships } = source;
	const selected = subfields(name, info, fields);
	return {
		columns: selectedColumns(view, selected),
		args,
		related: selectedRelated(
			name,
			relationships,
			info,
			selected,
			selectionInRows,
		),
	};
}

// The same, when the fields give updates. A row's columns and related rows are in its update's data, and its lists
// are beside that.
function selectionInUpdates(
	source: Source,
	args: Arguments,
	info: GraphQLResolveInfo,
	fields: readonly FieldNode[],
): Selection {
	const type = updateTypeName(source.name);
	const selected = subfields(type, info, fields);
	const data = selected.filter(({ name }) => name.value === UpdateField.Data);
	const inData = selectionInRows(source, args, info, data);
	refuseLists(inData.related);
	// A related row can have the name of an update's own field, such as data
	const lists = new Map(
		[...source.relationships].filter(([, { many }]) => many),
	);
	return {
		...inData,
		related: [
			...inData.related,
			...selectedRelated(type, lists, info, selected, selectionInUpdates),
		],
	};
}

// The schema allows a list inside data, which has the same type as a query's rows
function refuseLists(related: Related[]): void {
	for (const { name, relationship, selection } of related) {
		if (relationship.many) {
			throw new GraphQLError(
				`A subscription has '${name}' beside '${UpdateField.Data}', and not inside it`,
			);
		}
		refuseLists(selection.related);
	}
}

// The key is always the first, whether or not it's selected, since it tells rows apart
function selectedColumns(view: View, fields: FieldNode[]): Column[] {
	const names = new Set(fields.map((field) => field.name.value));
	names.delete(view.key.name);
	const others = [...view.columns.values()].filter(({ name }) =>
		names.has(name),
	);
	return [view.key, ...others];
}

// Which of the relationships the fields select. The fields are all of the type.
function selectedRelated(
	type: string,
	relationships: Map<string, Relationship>,
	info: GraphQLResolveInfo,
	fields: FieldNode[],
	selectionOf: typeof selectionInRows,
): Related[] {
	return [...relationships].flatMap(([name, relationship]) => {
		const named = fields.filter((field) => field.name.value === name);
		if (named.length === 0) {
			return [];
		}
		const args = toArguments(argumentValues(type, name, info, named));
		const selection = selectionOf(relationship.source, args, info, named);
		return [{ name, relationship, selection }];
	});
}

// What the request asks of a list. It can ask for the same one twice, but only gets it once.
function argumentValues(
	type: string,
	name: string,
	info: GraphQLResolveInfo,
	fields: FieldNode[],
): ArgumentValues {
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
function subfields(
	type: string,
	info: GraphQLResolveInfo,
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
