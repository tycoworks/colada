// What a request selects of a source
import { collectSubFields } from "@graphql-tools/utils";
import { getNamedType, isObjectType, type GraphQLResolveInfo } from "graphql";
import assert from "node:assert/strict";
import type { Column, Source } from "../config/types.ts";

// The key is always one of them, since it's what tells rows apart
export function selectedColumns(
	source: Source,
	info: GraphQLResolveInfo,
): Column[] {
	const names = selectedFields(info);
	return [...source.columns.values()].filter(
		(column) => names.has(column.name) || column.name === source.key.name,
	);
}

function selectedFields(info: GraphQLResolveInfo): Set<string> {
	const type = getNamedType(info.returnType);
	assert(isObjectType(type), `${info.fieldName} has no fields to select`);
	const { fields } = collectSubFields(
		info.schema,
		info.fragments,
		info.variableValues,
		type,
		[...info.fieldNodes],
	);
	return new Set([...fields.values()].flat().map((field) => field.name.value));
}
