// How SQL writes each way to compare a column
import { PostgresType, type Column } from "@tycoworks/colada-common";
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
import { Operator } from "../api/arguments.ts";
import type { Source } from "../config/types.ts";
import { qualified, rank } from "./columns.ts";

// The condition on a source's column, for what the client gave
type Comparison = (source: Source, column: Column, given: unknown) => SQL;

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
	[Operator.IsNull]: (source, column, given) =>
		given === true
			? isNull(qualified(source.view, column.name))
			: isNotNull(qualified(source.view, column.name)),
	[Operator.Like]: comparing(like),
	[Operator.Nlike]: comparing(notLike),
	[Operator.Ilike]: comparing(ilike),
	[Operator.Nilike]: comparing(notIlike),
	[Operator.Regex]: comparing((column, pattern) => sql`${column} ~ ${pattern}`),
	[Operator.Nregex]: comparing(
		(column, pattern) => sql`${column} !~ ${pattern}`,
	),
	[Operator.Iregex]: comparing(
		(column, pattern) => sql`${column} ~* ${pattern}`,
	),
	[Operator.Niregex]: comparing(
		(column, pattern) => sql`${column} !~* ${pattern}`,
	),
};

// Compares a column with one value
function comparing(compare: (column: SQL, value: SQL) => SQL): Comparison {
	return (source, column, given) =>
		compare(
			qualified(source.view, column.name),
			sql`${valueOf(column, given)}`,
		);
}

// Compares where a column and one value come in order
function ordering(compare: (column: SQL, value: SQL) => SQL): Comparison {
	return (source, column, given) =>
		compare(
			rank(column, qualified(source.view, column.name)),
			rank(column, sql`${valueOf(column, given)}`),
		);
}

// Compares a column with a list of values, which can be empty
function listing(compare: (column: SQL, values: unknown[]) => SQL): Comparison {
	return (source, column, given) => {
		assert(Array.isArray(given));
		return compare(
			qualified(source.view, column.name),
			given.map((value) => valueOf(column, value)),
		);
	};
}

// The database reads JSON as text
function valueOf({ type }: Column, given: unknown): unknown {
	return JSON_TYPES.includes(type) ? JSON.stringify(given) : given;
}
