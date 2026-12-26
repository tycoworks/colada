// Turns a request's filter into a condition in SQL
import { and, not, or, sql, type SQL } from "drizzle-orm";
import { GraphQLError } from "graphql";
import { Logic, type Comparisons, type Filter } from "../api/arguments.ts";
import { columnOf } from "../config/sources.ts";
import type { Column, Source } from "../config/types.ts";
import { IS_NULL, operatorsOf } from "./operators.ts";

// A row matches when it matches every part of the filter
export function toCondition(source: Source, filter: Filter): SQL {
	refuseNulls(filter);
	const {
		[Logic.And]: every = [],
		[Logic.Or]: some,
		[Logic.Not]: none,
		...columns
	} = filter;
	return allOf([
		...Object.entries(columns).map(([name, comparisons = {}]) =>
			compare(columnOf(source, name), comparisons),
		),
		...every.map((part) => toCondition(source, part)),
		some && anyOf(some.map((part) => toCondition(source, part))),
		none && not(toCondition(source, none)),
	]);
}

function compare(column: Column, comparisons: Comparisons): SQL {
	refuseNulls(comparisons);
	return allOf(
		operatorsOf(column)
			.filter(({ name }) => name in comparisons)
			.map(({ name, toSql }) => toSql(column, comparisons[name])),
	);
}

// A list with nothing in it matches every row
function allOf(conditions: (SQL | undefined)[]): SQL {
	return and(...conditions) ?? sql`true`;
}

// A list with nothing in it matches no rows
function anyOf(conditions: SQL[]): SQL {
	return or(...conditions) ?? sql`false`;
}

// GraphQL lets any part be null. SQL would match no rows with it, which looks the same as finding none.
function refuseNulls(parts: object): void {
	for (const [name, part] of Object.entries(parts)) {
		if (part === null) {
			throw new GraphQLError(
				`'${name}' can't be null. To find nulls, use '${IS_NULL}'`,
			);
		}
	}
}
