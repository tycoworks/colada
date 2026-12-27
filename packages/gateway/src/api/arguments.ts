// What a request can ask of a source's rows, besides its fields
import type { JsonObject, JsonValue } from "@bufbuild/protobuf";
import { Logic, type Direction } from "@tycoworks/colada-common";
import { columnOf } from "../config/sources.ts";
import type { Source } from "../config/types.ts";

export const Argument = {
	Where: "where",
	OrderBy: "order_by",
	Limit: "limit",
	Offset: "offset",
} as const;

// GraphQL has checked them against the schema. It lets any of them be null, which is the same as leaving it out.
export interface Arguments {
	// What a row has to match, with each column by the name callers use
	[Argument.Where]?: JsonObject | null;
	// The columns to sort by, in turn, each in an object of its own by the name callers use
	[Argument.OrderBy]?: Record<string, Direction>[] | null;
	[Argument.Limit]?: number | null;
	[Argument.Offset]?: number | null;
}

const LOGIC: string[] = Object.values(Logic);

// The arguments as the connector takes them, with each column by its view's own name
export function toViewNames(source: Source, args: Arguments) {
	const where = args[Argument.Where];
	const sorts = args[Argument.OrderBy] ?? [];
	return {
		where: where ? renameColumns(source, where) : undefined,
		orderBy: sorts
			.flatMap((sort) => Object.entries(sort))
			.map(([name, direction]) => ({
				column: columnOf(source, name).from,
				direction,
			})),
		limit: args[Argument.Limit] ?? undefined,
		offset: args[Argument.Offset] ?? undefined,
	};
}

function renameColumns(source: Source, filter: JsonObject): JsonObject {
	return Object.fromEntries(
		Object.entries(filter).map(([name, part]) =>
			LOGIC.includes(name)
				? [name, renameWithin(source, part)]
				: [columnOf(source, name).from, part],
		),
	);
}

// _not holds a filter, and _and and _or each hold a list of them. A null stays, for the connector to refuse.
function renameWithin(source: Source, part: JsonValue): JsonValue {
	if (Array.isArray(part)) {
		return part.map((filter) => renameWithin(source, filter));
	}
	return part !== null && typeof part === "object"
		? renameColumns(source, part)
		: part;
}
