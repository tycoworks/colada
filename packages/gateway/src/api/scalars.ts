// The GraphQL type for each Postgres type
import {
	GraphQLBoolean,
	GraphQLFloat,
	GraphQLInt,
	GraphQLScalarType,
	GraphQLString,
} from "graphql";
import { PostgresType } from "../config/types.ts";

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
	[PostgresType.Json]: scalar("json"),
	[PostgresType.Jsonb]: scalar("jsonb"),
	[PostgresType.Bytea]: scalar("bytea"),
};

// Sends each value as the connector gives it
function scalar(name: string) {
	return new GraphQLScalarType({ name });
}

// The connector gives int8 and numeric as text, which keeps every digit. Clients get a number, which keeps
// about 15.
function numberFromText(name: string) {
	return new GraphQLScalarType({ name, coerceOutputValue: Number });
}

// Postgres fills a bpchar out to its length with spaces, which mean nothing
function withoutPadding(name: string) {
	return new GraphQLScalarType({
		name,
		coerceOutputValue: (value) =>
			typeof value === "string" ? value.replace(/ +$/, "") : value,
	});
}
