// Writes the app's GraphQL schema, in GraphQL's own language
import { columnsOf, servedWith } from "../config/sources.ts";
import { Operation, type Column, type Source } from "../config/types.ts";
import { SCALARS, customScalars } from "./scalars.ts";

// The type that holds each operation's fields
export const RootType = {
	Query: "Query",
} as const;

export function generateSchema(sources: Source[]): string {
	return `
		# Types that Postgres has and GraphQL doesn't
		${scalarTypes(sources)}

		# The app's enums
		${enumTypes(sources)}

		# A row of each source
		${rowTypes(sources)}

		# Each source's rows, as they are now
		type ${RootType.Query} {
			${queryFields(sources)}
		}
	`;
}

function scalarTypes(sources: Source[]): string {
	return lines(customScalars(sources).map(({ name }) => `scalar ${name}`));
}

function enumTypes(sources: Source[]): string {
	const types = columnsOf(sources)
		.flatMap((column) => column.enum ?? [])
		.map(({ name, values }) => `enum ${name} { ${values.join(" ")} }`);
	// Columns can share an enum
	return lines([...new Set(types)]);
}

function rowTypes(sources: Source[]): string {
	return lines(
		sources.map(
			(source) => `type ${source.name} {
				${rowFields(source)}
			}`,
		),
	);
}

// Any column can be null but the key
function rowFields({ key, columns }: Source): string {
	return lines(
		[...columns.values()].map((column) => {
			const required = column.name === key.name ? "!" : "";
			return `${column.name}: ${typeName(column)}${required}`;
		}),
	);
}

function typeName(column: Column): string {
	return column.enum?.name ?? SCALARS[column.type].name;
}

function queryFields(sources: Source[]): string {
	return lines(
		servedWith(Operation.Query, sources).map(
			({ name }) => `${name}: [${name}!]!`,
		),
	);
}

function lines(texts: string[]): string {
	return texts.join("\n");
}
