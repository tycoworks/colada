// Turns a request's filter into a condition in SQL
import type { Column, View } from "@tycoworks/colada-common";
import { and, not, or, sql, type SQL } from "drizzle-orm";
import {
	InvalidArgumentsError,
	Logic,
	Operator,
	operatorsOf,
	type Comparisons,
	type Filter,
} from "./arguments.ts";
import { columnOf } from "./columns.ts";
import { COMPARISONS } from "./operators.ts";

// A row matches when it matches every part of the filter
export function toCondition(view: View, filter: Filter): SQL {
	refuseNulls(filter);
	const {
		[Logic.And]: every = [],
		[Logic.Or]: some,
		[Logic.Not]: none,
		...columns
	} = filter;
	return allOf([
		...Object.entries(columns).map(([name, comparisons]) =>
			compare(view, columnOf(view, name), comparisons),
		),
		...every.map((part) => toCondition(view, part)),
		some && anyOf(some.map((part) => toCondition(view, part))),
		none && not(toCondition(view, none)),
	]);
}

// A column matches when it matches every comparison
function compare(view: View, column: Column, comparisons: Comparisons): SQL {
	refuseNulls(comparisons);
	if (Object.keys(comparisons).length === 0) {
		throw new InvalidArgumentsError(
			`The filter has nothing to compare '${column.name}' with`,
		);
	}
	return allOf(
		operatorsOf(column)
			.filter((operator) => operator in comparisons)
			.map((operator) =>
				COMPARISONS[operator](view, column, comparisons[operator]),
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

// A client's filter can have a null for any part, whatever its type says. SQL would match no rows with it, which
// looks the same as finding none.
function refuseNulls(parts: object): void {
	if (Object.values(parts).includes(null)) {
		throw new InvalidArgumentsError(
			`A filter can't have a null in it. To find nulls, use '${Operator.IsNull}'`,
		);
	}
}
