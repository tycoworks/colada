// How SQL writes each way to compare a column
import { PostgresType, type Column, type View } from "@tycoworks/colada-common";
import {
	eq,
	gt,
	gte,
	ilike,
	inArray,
	isNotNull,
	isNull,
	like,
	lt,
	lte,
	ne,
	notIlike,
	notInArray,
	notLike,
	sql,
	type SQL,
} from "drizzle-orm";
import assert from "node:assert/strict";
import { Operator } from "./arguments.ts";
import { qualified, rank } from "./columns.ts";

// The condition on a view's column, for what the caller gave
type Comparison = (view: View, column: Column, given: unknown) => SQL;

const JSON_TYPES: PostgresType[] = [PostgresType.Json, PostgresType.Jsonb];

export const COMPARISONS: Record<Operator, Comparison> = {
	[Operator.Eq]: comparing(eq),
	[Operator.Neq]: comparing(ne),
	[Operator.Gt]: ordering(gt),
	[Operator.Gte]: ordering(gte),
	[Operator.Lt]: ordering(lt),
	[Operator.Lte]: ordering(lte),
	[Operator.In]: listing(inArray),
	[Operator.Nin]: listing(notInArray),
	[Operator.IsNull]: (view, column, given) =>
		given === true
			? isNull(qualified(view.name, column.name))
			: isNotNull(qualified(view.name, column.name)),
	[Operator.Like]: matching(like),
	[Operator.Nlike]: matching(notLike),
	[Operator.Ilike]: matching(ilike),
	[Operator.Nilike]: matching(notIlike),
	[Operator.Regex]: matching((text, pattern) => sql`${text} ~ ${pattern}`),
	[Operator.Nregex]: matching((text, pattern) => sql`${text} !~ ${pattern}`),
	[Operator.Iregex]: matching((text, pattern) => sql`${text} ~* ${pattern}`),
	[Operator.Niregex]: matching((text, pattern) => sql`${text} !~* ${pattern}`),
};

// Compares a column with one value
function comparing(compare: (column: SQL, value: SQL) => SQL): Comparison {
	return (view, column, given) =>
		compare(qualified(view.name, column.name), sql`${valueOf(column, given)}`);
}

// Compares a column's text with a pattern. The cast drops the spaces that the database pads a bpchar with, which
// clients don't see.
function matching(compare: (text: SQL, pattern: SQL) => SQL): Comparison {
	return comparing((column, pattern) =>
		compare(sql`cast(${column} as text)`, pattern),
	);
}

// Compares where a column and one value come in order
function ordering(compare: (column: SQL, value: SQL) => SQL): Comparison {
	return (view, column, given) =>
		compare(
			rank(column, qualified(view.name, column.name)),
			rank(column, sql`${valueOf(column, given)}`),
		);
}

// Compares a column with a list of values, which can be empty
function listing(compare: (column: SQL, values: unknown[]) => SQL): Comparison {
	return (view, column, given) => {
		assert(Array.isArray(given));
		return compare(
			qualified(view.name, column.name),
			given.map((value) => valueOf(column, value)),
		);
	};
}

// The database reads JSON as text
function valueOf({ type }: Column, given: unknown): unknown {
	return JSON_TYPES.includes(type) ? JSON.stringify(given) : given;
}
