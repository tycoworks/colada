// What a request can ask of a source's rows, besides its fields
import { PostgresType, type Column } from "@tycoworks/colada-common";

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

// How a filter compares a column
export const Operator = {
	Eq: "_eq",
	Neq: "_neq",
	Gt: "_gt",
	Gte: "_gte",
	Lt: "_lt",
	Lte: "_lte",
	In: "_in",
	Nin: "_nin",
	IsNull: "_is_null",
	Like: "_like",
	Nlike: "_nlike",
	Ilike: "_ilike",
	Nilike: "_nilike",
	Regex: "_regex",
	Nregex: "_nregex",
	Iregex: "_iregex",
	Niregex: "_niregex",
} as const;
export type Operator = (typeof Operator)[keyof typeof Operator];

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
	// What a row has to match
	[Argument.Where]?: Filter | null;
	// The columns to sort by, in turn, each in an object of its own
	[Argument.OrderBy]?: Record<string, Direction>[] | null;
	[Argument.Limit]?: number | null;
	[Argument.Offset]?: number | null;
}

// Comparisons on columns, by their names, and other filters
export type Filter = {
	[Logic.And]?: Filter[];
	[Logic.Or]?: Filter[];
	[Logic.Not]?: Filter;
} & Record<string, Comparisons>;

// What to compare a column with, by each operator's name. It can be anything JSON holds.
export type Comparisons = Record<string, unknown>;

const OPERATORS = Object.values(Operator);

// The database matches the regular expressions, so they're in its own syntax
const TEXT_ONLY: Operator[] = [
	Operator.Like,
	Operator.Nlike,
	Operator.Ilike,
	Operator.Nilike,
	Operator.Regex,
	Operator.Nregex,
	Operator.Iregex,
	Operator.Niregex,
];

const TEXT_TYPES: PostgresType[] = [
	PostgresType.Text,
	PostgresType.Varchar,
	PostgresType.Bpchar,
];

// The ways a column can be compared
export function operatorsOf({ type, enum: ofEnum }: Column): Operator[] {
	return TEXT_TYPES.includes(type) && !ofEnum
		? OPERATORS
		: OPERATORS.filter((operator) => !TEXT_ONLY.includes(operator));
}
