// Writes the SQL for what a request asks of a source
import { asc, desc, sql, type SQL } from "drizzle-orm";
import { QueryBuilder } from "drizzle-orm/pg-core";
import { GraphQLError } from "graphql";
import { Argument, Direction, type Arguments } from "../api/arguments.ts";
import { columnOf } from "../config/sources.ts";
import type { Column, Source } from "../config/types.ts";
import type { Statement } from "../connector.ts";
import { identifier, rank } from "./columns.ts";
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

// Each row's values are in the columns' order. Drizzle only writes the SQL here, and the connector runs it.
export function selectRows(
	source: Source,
	columns: Column[],
	args: Arguments,
): Statement {
	const where = args[Argument.Where];
	const rows = new QueryBuilder()
		.select(fieldsOf(columns))
		.from(identifier(source.view))
		.where(where ? toCondition(source, where) : undefined)
		.orderBy(...sortsOf(source, args))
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

function fieldsOf(columns: Column[]): Record<string, SQL> {
	return Object.fromEntries(
		columns.map(({ name, from }) => [name, identifier(from)]),
	);
}

function sortsOf(source: Source, args: Arguments): SQL[] {
	const sorts = args[Argument.OrderBy] ?? [];
	return sorts
		.flatMap((sort) => Object.entries(sort))
		.map(([name, direction]) => {
			const column = columnOf(source, name);
			return SORTS[direction](rank(column, identifier(column.from)));
		});
}

// How many rows to give, or to skip. Drizzle would leave out a negative limit, and so give every row.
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
