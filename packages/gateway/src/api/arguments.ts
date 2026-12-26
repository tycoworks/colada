// What a request can ask of a source's rows, besides its fields
export const Argument = {
	Where: "where",
	OrderBy: "order_by",
	Limit: "limit",
	Offset: "offset",
} as const;

// How a filter combines others
export const Logic = {
	And: "_and",
	Or: "_or",
	Not: "_not",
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
	[Argument.Where]?: Filter | null;
	// The columns to sort by, in turn, each in an object of its own by the name callers use
	[Argument.OrderBy]?: Record<string, Direction>[] | null;
	[Argument.Limit]?: number | null;
	[Argument.Offset]?: number | null;
}

// What a row has to match, which is every part. Each column is by the name callers use.
export type Filter = {
	[Logic.And]?: Filter[];
	[Logic.Or]?: Filter[];
	[Logic.Not]?: Filter;
} & Record<string, Comparisons | undefined>;

// What to compare a column with, by each operator's name
export type Comparisons = Record<string, unknown>;
