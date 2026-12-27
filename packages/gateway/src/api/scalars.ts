// The GraphQL type for each Postgres type
import { PostgresType } from "@tycoworks/colada-common";
import {
	GraphQLBoolean,
	GraphQLError,
	GraphQLFloat,
	GraphQLInt,
	GraphQLScalarType,
	GraphQLString,
	isSpecifiedScalarType,
} from "graphql";
import { columnsOf } from "../config/sources.ts";
import type { Source } from "../config/types.ts";

// GraphQL's own types where they fit, and a type of the same meaning as Postgres's for the rest
export const SCALARS: Record<PostgresType, GraphQLScalarType> = {
	[PostgresType.Int2]: scalar("smallint"),
	[PostgresType.Int4]: GraphQLInt,
	[PostgresType.Int8]: numberFromText("bigint"),
	[PostgresType.Float4]: GraphQLFloat,
	[PostgresType.Float8]: scalar("float8"),
	[PostgresType.Numeric]: numberFromText("numeric"),
	[PostgresType.Text]: GraphQLString,
	[PostgresType.Varchar]: GraphQLString,
	[PostgresType.Bpchar]: withoutPadding("bpchar"),
	[PostgresType.Bool]: GraphQLBoolean,
	[PostgresType.Uuid]: scalar("uuid"),
	[PostgresType.Timestamp]: scalar("timestamp"),
	[PostgresType.Timestamptz]: scalar("timestamptz"),
	[PostgresType.Date]: scalar("date"),
	[PostgresType.Time]: scalar("time"),
	[PostgresType.Interval]: scalar("interval"),
	[PostgresType.Json]: json("json"),
	[PostgresType.Jsonb]: json("jsonb"),
	[PostgresType.Bytea]: scalar("bytea"),
};

// The types that aren't GraphQL's own, of the sources' columns
export function customScalars(sources: Source[]): GraphQLScalarType[] {
	const scalars = new Set(columnsOf(sources).map(({ type }) => SCALARS[type]));
	return [...scalars].filter((scalar) => !isSpecifiedScalarType(scalar));
}

// Sends each value as the connector gives it
function scalar(name: string) {
	return new GraphQLScalarType({ name, coerceInputValue: checkedValue });
}

// Takes anything, since JSON can be a list or an object
function json(name: string) {
	return new GraphQLScalarType({ name });
}

// The connector gives int8 and numeric as text, which keeps every digit. Clients get a number, which keeps
// about 15. NaN and infinity stay as text, since JSON has no number for them.
function numberFromText(name: string) {
	return new GraphQLScalarType({
		name,
		coerceInputValue: checkedValue,
		coerceOutputValue: (text) => {
			const value = Number(text);
			return Number.isFinite(value) ? value : text;
		},
	});
}

// Postgres fills a bpchar out to its length with spaces, which mean nothing
function withoutPadding(name: string) {
	return new GraphQLScalarType({
		name,
		coerceInputValue: checkedValue,
		coerceOutputValue: (value) =>
			typeof value === "string" ? value.replace(/ +$/, "") : value,
	});
}

// Checks a value that a client sends. The database checks that it's one of the type's.
function checkedValue(value: unknown): unknown {
	if (typeof value === "object") {
		throw new GraphQLError("Expected one value, not a list or an object");
	}
	// JavaScript reads a number that's too large for it as infinity
	if (value === Infinity || value === -Infinity) {
		throw new GraphQLError("The number is too large");
	}
	return value;
}
