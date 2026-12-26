// Turns a request's filter into a condition in SQL
import type { JsonValue } from "@bufbuild/protobuf";
import {
	Logic,
	operatorsOf,
	type Column,
	type View,
} from "@tycoworks/colada-common";
import { and, not, or, sql, type SQL } from "drizzle-orm";
import { InvalidRequestError } from "../database/types.ts";
import { listOf, partsOf } from "./checks.ts";
import { columnOf } from "./columns.ts";
import { COMPARISONS } from "./operators.ts";

// A row matches when it matches every part of the filter
export function toCondition(view: View, filter: JsonValue): SQL {
	return allOf(
		partsOf(filter).map(([name, part]) => {
			switch (name) {
				case Logic.And:
					return allOf(toConditions(view, part));
				case Logic.Or:
					return anyOf(toConditions(view, part));
				case Logic.Not:
					return not(toCondition(view, part));
				default:
					return compare(columnOf(view, name), part);
			}
		}),
	);
}

function toConditions(view: View, filters: JsonValue): SQL[] {
	return listOf(filters).map((filter) => toCondition(view, filter));
}

// A column matches when it matches every comparison
function compare(column: Column, comparisons: JsonValue): SQL {
	return allOf(
		partsOf(comparisons).map(([name, given]) => {
			const operator = operatorsOf(column).find((known) => known === name);
			if (operator === undefined) {
				throw new InvalidRequestError(
					`'${column.name}' can't be compared with '${name}'`,
				);
			}
			return COMPARISONS[operator](column, given);
		}),
	);
}

// A list with nothing in it matches every row
function allOf(conditions: SQL[]): SQL {
	return and(...conditions) ?? sql`true`;
}

// A list with nothing in it matches no rows
function anyOf(conditions: SQL[]): SQL {
	return or(...conditions) ?? sql`false`;
}
