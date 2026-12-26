// The app's GraphQL schema, with a query for each source that serves one
import {
	GraphQLEnumType,
	GraphQLList,
	GraphQLNonNull,
	GraphQLObjectType,
	GraphQLSchema,
	type GraphQLFieldConfig,
	type GraphQLFieldConfigMap,
	type GraphQLOutputType,
} from "graphql";
import {
	Operation,
	type Column,
	type Enum,
	type Source,
} from "../config/types.ts";
import type { Connector, Row } from "../connector.ts";
import { selectRows } from "../sql.ts";
import { SCALARS } from "./scalars.ts";
import { selectedColumns } from "./selection.ts";

type Field = GraphQLFieldConfig<unknown, unknown>;
type Fields = GraphQLFieldConfigMap<unknown, unknown>;
type EnumTypes = Map<string, GraphQLEnumType>;

export function buildSchema(
	sources: Map<string, Source>,
	connector: Connector,
): GraphQLSchema {
	const enumTypes = toEnumTypes(sources);
	const queries: Fields = {};
	for (const [name, source] of sources) {
		if (source.serve.includes(Operation.Query)) {
			queries[name] = queryField(source, enumTypes, connector);
		}
	}
	return new GraphQLSchema({
		query: new GraphQLObjectType({ name: "Query", fields: queries }),
	});
}

// GraphQL takes one type for each name, so columns with the same enum share its type
function toEnumTypes(sources: Map<string, Source>): EnumTypes {
	const types: EnumTypes = new Map();
	for (const { columns } of sources.values()) {
		for (const { enum: columnEnum } of columns.values()) {
			if (columnEnum && !types.has(columnEnum.name)) {
				types.set(columnEnum.name, toEnumType(columnEnum));
			}
		}
	}
	return types;
}

function toEnumType({ name, values }: Enum): GraphQLEnumType {
	return new GraphQLEnumType({
		name,
		values: Object.fromEntries(values.map((value) => [value, { value }])),
	});
}

// A source's rows, as they are now
function queryField(
	source: Source,
	enumTypes: EnumTypes,
	connector: Connector,
): Field {
	const row = new GraphQLNonNull(rowType(source, enumTypes));
	return {
		type: new GraphQLNonNull(new GraphQLList(row)),
		resolve: async (_parent, _args, _context, info) => {
			const columns = selectedColumns(source, info);
			const sql = selectRows(source, columns);
			const rows = await connector.query(sql, info.getAbortSignal());
			return rows.map((row) => toObject(columns, row));
		},
	};
}

function rowType(source: Source, enumTypes: EnumTypes): GraphQLObjectType {
	const fields: Fields = {};
	for (const column of source.columns.values()) {
		fields[column.name] = { type: columnType(source, column, enumTypes) };
	}
	return new GraphQLObjectType({ name: source.name, fields });
}

// Any column can be null but the key
function columnType(
	source: Source,
	column: Column,
	enumTypes: EnumTypes,
): GraphQLOutputType {
	const type =
		(column.enum && enumTypes.get(column.enum.name)) ?? SCALARS[column.type];
	return column.name === source.key.name ? new GraphQLNonNull(type) : type;
}

function toObject(columns: Column[], row: Row): Record<string, unknown> {
	return Object.fromEntries(columns.map(({ name }, at) => [name, row[at]]));
}
