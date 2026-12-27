// What a request can ask of a source's rows, besides its fields
import type { Arguments, Direction, Filter } from "../database/arguments.ts";

export const Argument = {
	Where: "where",
	OrderBy: "order_by",
	Limit: "limit",
	Offset: "offset",
} as const;

// The arguments as GraphQL gives them. It has checked them against the schema. It lets any of them be null, which
// is the same as leaving it out.
export interface ArgumentValues {
	// What a row has to match
	[Argument.Where]?: Filter | null;
	// The columns to sort by, in turn, each in an object of its own
	[Argument.OrderBy]?: Record<string, Direction>[] | null;
	[Argument.Limit]?: number | null;
	[Argument.Offset]?: number | null;
}

// The same arguments, without any that are null. A null inside the filter stays, since leaving it out would match
// more rows.
export function toArguments(values: ArgumentValues): Arguments {
	const sorts = values[Argument.OrderBy] ?? [];
	return {
		where: values[Argument.Where] ?? undefined,
		sorts: sorts
			.flatMap((sort) => Object.entries(sort))
			.map(([column, direction]) => ({ column, direction })),
		limit: values[Argument.Limit] ?? undefined,
		offset: values[Argument.Offset] ?? undefined,
	};
}
