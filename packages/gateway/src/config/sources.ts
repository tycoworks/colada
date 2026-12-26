// Turns schema.yaml into the sources callers read
import { readSchema, type Schema } from "./schema.ts";
import {
	PostgresType,
	type Column,
	type Relationship,
	type Source,
} from "./types.ts";

// A table or view, before api names it. Its columns still have the view's own names.
interface View {
	name: string;
	key: Column;
	columns: Map<string, Column>;
}

// The app's sources, by the names callers use. Throws if the file has a mistake.
export function loadSources(path: string): Map<string, Source> {
	const schema = readSchema(path);
	checkForeignKeys(schema);
	const views = readViews(schema);
	const sources = nameSources(schema, views);
	relateSources(schema, sources);
	return sources;
}

function checkForeignKeys({ sources: views }: Schema): void {
	for (const [view, { columns, foreign_keys }] of views) {
		const use = `Source '${view}' has a foreign key`;
		for (const [column, referenced] of foreign_keys) {
			lookup(columns, column, `${use} on unknown column '${column}'`);
			lookup(views, referenced, `${use} to unknown source '${referenced}'`);
		}
	}
}

// Every view in the file. One that api doesn't name is read too, to check it.
function readViews({ sources, enums }: Schema): Map<string, View> {
	const views = new Map<string, View>();
	for (const [name, { primary_key, columns: types }] of sources) {
		const columns = readColumns(name, types, enums);
		const key = lookup(
			columns,
			primary_key,
			`Source '${name}' has unknown column '${primary_key}' as its primary key`,
		);
		views.set(name, { name, key, columns });
	}
	return views;
}

function readColumns(
	view: string,
	types: Map<string, string>,
	enums: Map<string, string[]>,
): Map<string, Column> {
	const columns = new Map<string, Column>();
	for (const [name, typeName] of types) {
		const values = enums.get(typeName);
		columns.set(name, {
			name,
			from: name,
			type: values ? PostgresType.Text : readType(typeName, name, view),
			enum: values && { name: typeName, values },
		});
	}
	return columns;
}

function readType(name: string, column: string, view: string): PostgresType {
	const types = Object.values(PostgresType);
	const type = types.find((type) => type === name);
	if (type === undefined) {
		throw new Error(
			`Column '${column}' of source '${view}' has unknown type '${name}'. It can be one of the file's enums, or ${types.join(", ")}`,
		);
	}
	return type;
}

// Every name in api, as a source that reads its view
function nameSources(
	{ api }: Schema,
	views: Map<string, View>,
): Map<string, Source> {
	const sources = new Map<string, Source>();
	for (const [name, { source, serve, columns: newNames }] of api) {
		const view = lookup(
			views,
			source,
			`API name '${name}' reads unknown source '${source}'`,
		);
		checkNewNames(name, view, newNames);
		sources.set(name, {
			name,
			view: view.name,
			serve,
			key: rename(view.key, newNames),
			columns: renameColumns(name, view, newNames),
			relationships: new Map(),
		});
	}
	return sources;
}

function checkNewNames(
	name: string,
	view: View,
	newNames: Map<string, string>,
): void {
	for (const column of newNames.keys()) {
		lookup(
			view.columns,
			column,
			`API name '${name}' renames unknown column '${column}' of source '${view.name}'`,
		);
	}
}

// The view's columns by the names callers use, and no two can share one
function renameColumns(
	name: string,
	view: View,
	newNames: Map<string, string>,
): Map<string, Column> {
	const columns = new Map<string, Column>();
	for (const original of view.columns.values()) {
		const column = rename(original, newNames);
		const other = columns.get(column.name);
		if (other) {
			throw new Error(
				`API name '${name}' has two columns named '${column.name}', from '${other.from}' and '${column.from}'`,
			);
		}
		columns.set(column.name, column);
	}
	return columns;
}

function rename(column: Column, newNames: Map<string, string>): Column {
	return { ...column, name: newNames.get(column.from) ?? column.name };
}

// Follows each foreign key from every source that reads its view to every source that reads the view
// it references
function relateSources(
	{ sources: views }: Schema,
	sources: Map<string, Source>,
): void {
	const reading = (view: string) =>
		[...sources.values()].filter((source) => source.view === view);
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
	const key = target.key.from;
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

function lookup<T>(entries: Map<string, T>, name: string, problem: string): T {
	const entry = entries.get(name);
	if (entry === undefined) {
		throw new Error(problem);
	}
	return entry;
}
