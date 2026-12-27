// Turns schema.yaml into the sources callers read
import {
	lookup,
	readSchema,
	readViews,
	type Column,
	type Enum,
	type Operation,
	type Schema,
	type View,
} from "@tycoworks/colada-common";
import { assertEnumValueName, assertName } from "graphql";
import type { Relationship, Source } from "./types.ts";

// Throws if the file has a mistake
export function loadSources(path: string): Source[] {
	const schema = readSchema(path);
	const views = readViews(schema);
	const sources = nameSources(schema, views);
	checkNames(sources);
	relateSources(schema, sources);
	return sources;
}

// The sources callers can read with an operation
export function servedWith(operation: Operation, sources: Source[]): Source[] {
	return sources.filter(({ serve }) => serve.includes(operation));
}

export function columnsOf(sources: Source[]): Column[] {
	return sources.flatMap(({ columns }) => [...columns.values()]);
}

// Every name in api, as a source that reads its view
function nameSources({ api }: Schema, views: Map<string, View>): Source[] {
	const sources: Source[] = [];
	for (const [name, { source, serve }] of api) {
		const view = lookup(
			views,
			source,
			`API name '${name}' reads unknown source '${source}'`,
		);
		sources.push({
			name,
			view: view.name,
			serve,
			key: view.key,
			columns: view.columns,
			relationships: new Map(),
		});
	}
	return sources;
}

// GraphQL allows fewer names than Postgres does, so this checks every one that callers use
function checkNames(sources: Source[]): void {
	for (const { name, view, columns } of sources) {
		checkName(name, `API name '${name}' isn't allowed`);
		for (const column of columns.values()) {
			checkName(
				column.name,
				`Column '${column.name}' of source '${view}' isn't allowed. The view has to give it another name`,
			);
			if (column.enum) {
				checkEnum(column.enum);
			}
		}
	}
}

function checkEnum({ name, values }: Enum): void {
	checkName(name, `Enum '${name}' isn't allowed`);
	for (const value of values) {
		checkName(
			value,
			`Enum '${name}' can't have the value '${value}'`,
			assertEnumValueName,
		);
	}
}

// GraphQL's own reason is the error's cause
function checkName(
	name: string,
	problem: string,
	assertAllowed = assertName,
): void {
	try {
		assertAllowed(name);
	} catch (cause) {
		throw new Error(problem, { cause });
	}
}

// Follows each foreign key from every source that reads its view to every source that reads the view
// it references
function relateSources({ sources: views }: Schema, sources: Source[]): void {
	const reading = (view: string) =>
		sources.filter((source) => source.view === view);
	for (const [view, { foreign_keys }] of views) {
		for (const [column, referenced] of foreign_keys) {
			for (const source of reading(view)) {
				for (const target of reading(referenced)) {
					relate(source, column, target);
				}
			}
		}
	}
}

// Relates a source to the one its column references, and that one back to it
function relate(source: Source, column: string, target: Source): void {
	const key = target.key.name;
	addRelationship(source, {
		source: target,
		column,
		relatedColumn: key,
		many: false,
	});
	addRelationship(target, {
		source,
		column: key,
		relatedColumn: column,
		many: true,
	});
}

// Its name is the related source's
function addRelationship(source: Source, relationship: Relationship): void {
	const { name } = relationship.source;
	if (source.relationships.has(name)) {
		throw new Error(
			`Source '${source.name}' has two relationships named '${name}'. Two foreign keys between the same sources, or one from a source to itself, aren't supported yet`,
		);
	}
	source.relationships.set(name, relationship);
}
