// What a request can ask of a source's rows, besides its fields
import type { JsonObject } from "@bufbuild/protobuf";
import type { Direction } from "@tycoworks/colada-common";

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

// The arguments as the connector takes them
export function toConnectorArguments(args: Arguments) {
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
