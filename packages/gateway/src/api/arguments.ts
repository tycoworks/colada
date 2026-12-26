// What a request can ask of a source's rows, besides its fields
export const Argument = {
	OrderBy: "order_by",
	Limit: "limit",
	Offset: "offset",
} as const;

// Which way a column sorts, and where its nulls go
export const Direction = {
	Asc: "asc",
	AscNullsFirst: "asc_nulls_first",
	AscNullsLast: "asc_nulls_last",
	Desc: "desc",
	DescNullsFirst: "desc_nulls_first",
	DescNullsLast: "desc_nulls_last",
} as const;
export type Direction = (typeof Direction)[keyof typeof Direction];

// GraphQL has checked them against the schema. It lets any of them be null, which is the same as leaving it out.
export interface Arguments {
	// The columns to sort by, in turn, each in an object of its own by the name callers use
	[Argument.OrderBy]?: Record<string, Direction>[] | null;
	[Argument.Limit]?: number | null;
	[Argument.Offset]?: number | null;
}
