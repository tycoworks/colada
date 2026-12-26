// How SQL writes each way to compare a column
import type { JsonValue } from "@bufbuild/protobuf";
import { Operator, type Column } from "@tycoworks/colada-common";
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
import { booleanOf, listOf, valueOf } from "./checks.ts";
import { identifier, rank } from "./columns.ts";

// The condition on a column, for what the caller gave
type Comparison = (column: Column, given: JsonValue) => SQL;

export const COMPARISONS: Record<Operator, Comparison> = {
	[Operator.Eq]: comparing(eq),
	[Operator.Neq]: comparing(ne),
	[Operator.Gt]: ordering(gt),
	[Operator.Gte]: ordering(gte),
	[Operator.Lt]: ordering(lt),
	[Operator.Lte]: ordering(lte),
	[Operator.In]: listing(inArray),
	[Operator.Nin]: listing(notInArray),
	[Operator.IsNull]: ({ name }, given) =>
		booleanOf(given) ? isNull(identifier(name)) : isNotNull(identifier(name)),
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
	return (column, given) =>
		compare(identifier(column.name), sql`${valueOf(column, given)}`);
}

// Compares where a column and one value come in order
function ordering(compare: (column: SQL, value: SQL) => SQL): Comparison {
	return (column, given) =>
		compare(
			rank(column, identifier(column.name)),
			rank(column, sql`${valueOf(column, given)}`),
		);
}

// Compares a column with a list of values, which can be empty
function listing(
	compare: (column: SQL, values: JsonValue[]) => SQL,
): Comparison {
	return (column, given) =>
		compare(
			identifier(column.name),
			listOf(given).map((value) => valueOf(column, value)),
		);
}
