// Writes the SQL for what a request selects from a source
import type { Column } from "@tycoworks/colada-common";
import { asc, desc, sql, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { GraphQLError } from "graphql";
import { Argument, Direction, type Arguments } from "../api/arguments.ts";
import type { Source } from "../config/types.ts";
import type { Statement } from "../connector.ts";
import { columnOf, identifier, qualified, rank } from "./columns.ts";
import { toCondition } from "./filter.ts";

// How SQL writes each direction
const SORTS: Record<Direction, (column: SQL) => SQL> = {
	[Direction.Asc]: asc,
	[Direction.AscNullsFirst]: (column) => sql`${asc(column)} nulls first`,
	[Direction.AscNullsLast]: (column) => sql`${asc(column)} nulls last`,
	[Direction.Desc]: desc,
	[Direction.DescNullsFirst]: (column) => sql`${desc(column)} nulls first`,
	[Direction.DescNullsLast]: (column) => sql`${desc(column)} nulls last`,
};

// Each row's values are in the columns' order
export function selectRows(
	source: Source,
	columns: Column[],
	args: Arguments,
): Statement {
	const where = args[Argument.Where];
	const rows = new QueryBuilder()
		.select(toFields(source, columns))
		.from(identifier(source.view))
		.where(where ? toCondition(source, where) : undefined)
		.orderBy(...toSorts(source, args))
		.$dynamic();
	const limit = countOf(Argument.Limit, args);
	if (limit !== undefined) {
		rows.limit(limit);
	}
	const offset = countOf(Argument.Offset, args);
	if (offset !== undefined) {
		rows.offset(offset);
	}
	return rows.toSQL();
}

function toFields(source: Source, columns: Column[]): Record<string, SQL> {
	return Object.fromEntries(
		columns.map((column) => [column.name, qualified(source, column)]),
	);
}

function toSorts(source: Source, args: Arguments): SQL[] {
	const sorts = args[Argument.OrderBy] ?? [];
	return sorts
		.flatMap((sort) => Object.entries(sort))
		.map(([name, direction]) => {
			const column = columnOf(source, name);
			return SORTS[direction](rank(column, qualified(source, column)));
		});
}

// How many rows to give, or to skip. The database refuses a negative one too, but clients wouldn't see why.
function countOf(
	argument: typeof Argument.Limit | typeof Argument.Offset,
	args: Arguments,
): number | undefined {
	const count = args[argument] ?? undefined;
	if (count !== undefined && count < 0) {
		throw new GraphQLError(`'${argument}' can't be negative`);
	}
	return count;
}
