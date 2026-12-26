// The ways a filter can compare a column. Each one is in a table here, for the schema and for the SQL.
import { PostgresType } from "@tycoworks/colada-service";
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
import { GraphQLBoolean } from "graphql";
import assert from "node:assert/strict";
import type { Column } from "../config/types.ts";
import { identifier, rank } from "./columns.ts";

interface Operator {
	name: string;
	// The GraphQL type of what a client gives it, from the column's own
	takes: (type: string) => string;
	// The condition on a column, for what a client gave
	toSql: (column: Column, given: unknown) => SQL;
}

export const IS_NULL = "_is_null";

const OPERATORS: Operator[] = [
	comparing("_eq", eq),
	comparing("_neq", ne),
	ordering("_gt", gt),
	ordering("_gte", gte),
	ordering("_lt", lt),
	ordering("_lte", lte),
	listing("_in", inArray),
	listing("_nin", notInArray),
	{
		name: IS_NULL,
		takes: () => GraphQLBoolean.name,
		toSql: ({ from }, given) =>
			given === true ? isNull(identifier(from)) : isNotNull(identifier(from)),
	},
];

// The database matches the regular expressions, so they're in its own syntax
const TEXT_OPERATORS: Operator[] = [
	...OPERATORS,
	comparing("_like", like),
	comparing("_nlike", notLike),
	comparing("_ilike", ilike),
	comparing("_nilike", notIlike),
	comparing("_regex", (column, pattern) => sql`${column} ~ ${pattern}`),
	comparing("_nregex", (column, pattern) => sql`${column} !~ ${pattern}`),
	comparing("_iregex", (column, pattern) => sql`${column} ~* ${pattern}`),
	comparing("_niregex", (column, pattern) => sql`${column} !~* ${pattern}`),
];

const TEXT_TYPES: PostgresType[] = [
	PostgresType.Text,
	PostgresType.Varchar,
	PostgresType.Bpchar,
];

export function operatorsOf({ type, enum: ofEnum }: Column): Operator[] {
	return TEXT_TYPES.includes(type) && !ofEnum ? TEXT_OPERATORS : OPERATORS;
}

// Compares a column with one value
function comparing(
	name: string,
	compare: (column: SQL, given: SQL) => SQL,
): Operator {
	return {
		name,
		takes: (type) => type,
		toSql: ({ from }, given) => compare(identifier(from), sql`${given}`),
	};
}

// Compares where a column and one value come in order
function ordering(
	name: string,
	compare: (column: SQL, given: SQL) => SQL,
): Operator {
	return {
		name,
		takes: (type) => type,
		toSql: (column, given) =>
			compare(
				rank(column, identifier(column.from)),
				rank(column, sql`${given}`),
			),
	};
}

// Compares a column with a list of values, which can be empty
function listing(
	name: string,
	compare: (column: SQL, given: unknown[]) => SQL,
): Operator {
	return {
		name,
		takes: (type) => `[${type}!]`,
		toSql: ({ from }, given) => {
			assert(Array.isArray(given));
			return compare(identifier(from), given);
		},
	};
}
