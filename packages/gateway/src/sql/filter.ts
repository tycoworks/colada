// Turns a request's filter into a condition in SQL
import type { Column } from "@tycoworks/colada-common";
import { and, not, or, sql, type SQL } from "drizzle-orm";
import { GraphQLError } from "graphql";
import {
	Logic,
	Operator,
	operatorsOf,
	type Comparisons,
	type Filter,
} from "../api/arguments.ts";
import type { Source } from "../config/types.ts";
import { columnOf } from "./columns.ts";
import { COMPARISONS } from "./operators.ts";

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
		...Object.entries(columns).map(([name, comparisons]) =>
			compare(source, columnOf(source, name), comparisons),
		),
		...every.map((part) => toCondition(source, part)),
		some && anyOf(some.map((part) => toCondition(source, part))),
		none && not(toCondition(source, none)),
	]);
}

// A column matches when it matches every comparison
function compare(
	source: Source,
	column: Column,
	comparisons: Comparisons,
): SQL {
	refuseNulls(comparisons);
	if (Object.keys(comparisons).length === 0) {
		throw new GraphQLError(
			`The filter has nothing to compare '${column.name}' with`,
		);
	}
	return allOf(
		operatorsOf(column)
			.filter((operator) => operator in comparisons)
			.map((operator) =>
				COMPARISONS[operator](source, column, comparisons[operator]),
			),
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
	if (Object.values(parts).includes(null)) {
		throw new GraphQLError(
			`A filter can't have a null in it. To find nulls, use '${Operator.IsNull}'`,
		);
	}
}
