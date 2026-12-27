// What a request can ask of a view's rows, besides its columns
import { PostgresType, type Column } from "@tycoworks/colada-common";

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

export interface Arguments {
	// What a row has to match
	where?: Filter;
	// The columns to sort by, in turn
	sorts: Sort[];
	limit?: number;
	offset?: number;
}

// Comparisons on columns, by their names, and other filters
export type Filter = {
	[Logic.And]?: Filter[];
	[Logic.Or]?: Filter[];
	[Logic.Not]?: Filter;
} & Record<string, Comparisons>;

// What to compare a column with, by each operator's name. It can be anything JSON holds.
export type Comparisons = Record<string, unknown>;

interface Sort {
	column: string;
	direction: Direction;
}

// Arguments that can't be used. The message says why.
export class InvalidArgumentsError extends Error {}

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
