// Answers what clients ask of the app's GraphQL schema, through the connector
import type { GraphQLFieldResolver, GraphQLScalarType } from "graphql";
import { servedWith } from "../config/sources.ts";
import { Operation, type Column, type Source } from "../config/types.ts";
import type { Connector, Row } from "../connector.ts";
import { selectRows } from "../sql.ts";
import { customScalars } from "./scalars.ts";
import { RootType } from "./schema.ts";
import { selectedColumns } from "./selection.ts";

type Resolver = GraphQLFieldResolver<unknown, unknown>;

// By the schema's types, and then by their fields
export type Resolvers = Record<
	string,
	GraphQLScalarType | Record<string, Resolver>
>;

export function buildResolvers(
	sources: Source[],
	connector: Connector,
): Resolvers {
	const resolvers: Resolvers = {
		[RootType.Query]: queryResolvers(sources, connector),
	};
	for (const scalar of customScalars(sources)) {
		resolvers[scalar.name] = scalar;
	}
	return resolvers;
}

function queryResolvers(sources: Source[], connector: Connector) {
	const resolvers: Record<string, Resolver> = {};
	for (const source of servedWith(Operation.Query, sources)) {
		resolvers[source.name] = queryResolver(source, connector);
	}
	return resolvers;
}

// Gives a source's rows, as they are now
function queryResolver(source: Source, connector: Connector): Resolver {
	return async (_parent, _args, _context, info) => {
		const columns = selectedColumns(source, info);
		const sql = selectRows(source, columns);
		const rows = await connector.query(sql, info.getAbortSignal());
		return rows.map((row) => toObject(columns, row));
	};
}

function toObject(columns: Column[], row: Row): Record<string, unknown> {
	return Object.fromEntries(columns.map(({ name }, at) => [name, row[at]]));
}
