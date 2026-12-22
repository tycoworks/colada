// The Drizzle code for a database's tables and enums and a Materialize instance's views, as
// `colada pull` writes it
import { toSnakeCase } from "drizzle-orm/casing";
import pg from "pg";

interface Column {
	name: string;
	// Postgres's catalog name for the type, or the enum's name
	type: string;
	notNull: boolean;
	default: string | null;
	primary: boolean;
}

interface Relation {
	name: string;
	columns: Column[];
	// Set when the table's primary key spans several columns, which the output can't write yet
	compositeKey?: string[];
}

interface Enum {
	name: string;
	values: string[];
}

// What a catalog type becomes in Drizzle: its builder, and the options that builder needs
interface Builder {
	builder: string;
	options?: string;
}

// Postgres's names for the column types the output can write
const builders: Record<string, Builder> = {
	int4: { builder: "integer" },
	int8: { builder: "bigint", options: `{ mode: "number" }` },
	numeric: { builder: "numeric" },
	text: { builder: "text" },
	varchar: { builder: "varchar" },
	bool: { builder: "boolean" },
	timestamp: { builder: "timestamp" },
	timestamptz: { builder: "timestamp", options: `{ withTimezone: true }` },
	date: { builder: "date" },
	float8: { builder: "doublePrecision" },
	float4: { builder: "real" },
	uuid: { builder: "uuid" },
	jsonb: { builder: "jsonb" },
};

// Materialize's catalog spells types out, so these map them back to Postgres's names
const spelled: Record<string, string> = {
	integer: "int4",
	bigint: "int8",
	boolean: "bool",
	"character varying": "varchar",
	"timestamp without time zone": "timestamp",
	"timestamp with time zone": "timestamptz",
	"double precision": "float8",
	real: "float4",
};

// Names that can't be exports
const reserved = new Set(
	"break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static await implements interface package private protected public arguments eval".split(
		" ",
	),
);

// Runs a SELECT on a database, and says which database it was if that fails
async function select<Row>(
	label: string,
	url: string,
	sql: string,
): Promise<Row[]> {
	const client = new pg.Client({ connectionString: url });
	try {
		await client.connect();
		return (await client.query(sql)).rows as Row[];
	} catch (error) {
		throw new Error(
			`Couldn't read ${label}: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	} finally {
		await client.end().catch(() => undefined);
	}
}

interface ColumnRow {
	relation: string;
	name: string;
	type: string;
	not_null: boolean;
	default: string | null;
	primary_position: number | null;
}

// Groups a catalog's column rows, which arrive in order, into their tables or views
function relations(rows: ColumnRow[]): Relation[] {
	const found = new Map<string, Relation>();
	const keys = new Map<string, string[]>();
	for (const row of rows) {
		const relation = found.get(row.relation) ?? {
			name: row.relation,
			columns: [],
		};
		found.set(row.relation, relation);
		const primary = row.primary_position !== null;
		if (primary)
			keys.set(row.relation, [...(keys.get(row.relation) ?? []), row.name]);
		relation.columns.push({
			name: row.name,
			type: spelled[row.type] ?? row.type,
			notNull: row.not_null,
			default: row.default,
			primary: false,
		});
	}
	// A key of one column belongs to that column. A longer one belongs to the table.
	for (const [name, key] of keys) {
		const relation = found.get(name);
		if (!relation) continue;
		if (key.length > 1) relation.compositeKey = key;
		else
			for (const column of relation.columns)
				if (column.name === key[0]) column.primary = true;
	}
	return [...found.values()];
}

// The base tables and enums of Postgres's public schema
async function readPostgres(
	url: string,
): Promise<{ tables: Relation[]; enums: Enum[] }> {
	const rows = await select<ColumnRow>(
		"Postgres",
		url,
		`select c.table_name as relation, c.column_name as name, c.udt_name as type,
				c.is_nullable = 'NO' as not_null, c.column_default as "default", k.ordinal_position as primary_position
			from information_schema.columns c
			join information_schema.tables t
				on t.table_schema = c.table_schema and t.table_name = c.table_name
			left join (
				select u.table_schema, u.table_name, u.column_name, u.ordinal_position
				from information_schema.table_constraints p
				join information_schema.key_column_usage u
					on u.constraint_schema = p.constraint_schema and u.constraint_name = p.constraint_name
				where p.constraint_type = 'PRIMARY KEY'
			) k on k.table_schema = c.table_schema and k.table_name = c.table_name and k.column_name = c.column_name
			where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
			order by c.table_name, c.ordinal_position`,
	);
	const values = await select<{ name: string; value: string }>(
		"Postgres",
		url,
		`select t.typname as name, e.enumlabel as value
			from pg_type t
			join pg_enum e on e.enumtypid = t.oid
			join pg_namespace n on n.oid = t.typnamespace
			where n.nspname = 'public'
			order by t.typname, e.enumsortorder`,
	);
	const enums = new Map<string, string[]>();
	for (const { name, value } of values)
		enums.set(name, [...(enums.get(name) ?? []), value]);
	return {
		tables: relations(rows),
		enums: [...enums].map(([name, values]) => ({ name, values })),
	};
}

// The views and materialized views of Materialize's public schema
async function readMaterialize(url: string): Promise<Relation[]> {
	return relations(
		await select<ColumnRow>(
			"Materialize",
			url,
			`select o.name as relation, c.name, c.type, not c.nullable as not_null,
					null as "default", null as primary_position
				from mz_catalog.mz_columns c
				join mz_catalog.mz_objects o on o.id = c.id
				join mz_catalog.mz_schemas s on s.id = o.schema_id
				join mz_catalog.mz_databases d on d.id = s.database_id
				where s.name = 'public' and d.name = current_database()
					and o.type in ('view', 'materialized-view')
				order by o.name, c.position`,
		),
	);
}

// A name as a TypeScript key: snake_case becomes camelCase
function camel(name: string): string {
	return name.replace(/_([a-z0-9])/g, (_, letter: string) =>
		letter.toUpperCase(),
	);
}

// A name as an export, which has to be one TypeScript allows
function exported(name: string): string {
	const key = camel(name);
	if (!/^[A-Za-z_$][\w$]*$/.test(key) || reserved.has(key))
		throw new Error(`${name} can't be an export name (${key})`);
	return key;
}

// A column's key, quoted if it isn't a plain identifier
function keyOf(name: string, cased = false): string {
	const key = cased ? name : camel(name);
	return /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
}

// A string as the body of a template literal
function template(text: string): string {
	return text.replace(/[\\`]|\$\{/g, (match) => `\\${match}`);
}

// A column's default, as the Drizzle call that sets it
function defaultOf(expression: string): string {
	return /^\(?(now\(\)|current_timestamp)\)?(::[a-z ]+)?$/i.test(expression)
		? ".defaultNow()"
		: `.default(sql\`${template(expression)}\`)`;
}

// What one column writes, and the builders it needs imported
function write(
	table: string,
	column: Column,
	enums: Map<string, string>,
	used: Set<string>,
): string {
	const key = camel(column.name);
	// The key alone gives the column's name when casing turns it back into that name
	const named =
		toSnakeCase(key) === column.name ? "" : JSON.stringify(column.name);
	const enumeration = enums.get(column.type);
	let builder: string;
	let options: string | undefined;
	if (enumeration) builder = enumeration;
	else {
		const found = builders[column.type] as Builder | undefined;
		if (!found)
			throw new Error(
				`${table}.${column.name} is ${column.type}, which pull can't describe yet`,
			);
		({ builder, options } = found);
		used.add(builder);
	}
	const args = [named, options].filter(Boolean).join(", ");
	let code = `${builder}(${args})`;
	if (column.primary) code += ".primaryKey()";
	else if (column.notNull) code += ".notNull()";
	if (column.default !== null) {
		const set = defaultOf(column.default);
		if (set !== ".defaultNow()") used.add("sql");
		code += set;
	}
	return `\t${keyOf(column.name)}: ${code},`;
}

const byName = (a: { name: string }, b: { name: string }): number =>
	a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

// The file's imports: only what its code uses, in order
function imports(used: Set<string>): string {
	const builders = [...used]
		.filter((name) => name !== "sql")
		.sort((a, b) => a.localeCompare(b));
	const line = `import { ${builders.join(", ")} } from "drizzle-orm/pg-core";`;
	const lines = [
		line.length <= 100
			? line
			: `import {\n${builders.map((name) => `\t${name},`).join("\n")}\n} from "drizzle-orm/pg-core";`,
	];
	if (used.has("sql")) lines.unshift(`import { sql } from "drizzle-orm";`);
	return lines.join("\n");
}

// The file for the tables and enums and views read
export function render(
	tables: Relation[],
	enums: Enum[],
	views: Relation[],
): string {
	const used = new Set<string>();
	const enumNames = new Map(
		enums.map(({ name }) => [name, exported(name)] as const),
	);
	const names = new Set<string>(enumNames.values());
	const claim = (name: string): string => {
		const key = exported(name);
		if (names.has(key))
			throw new Error(
				`${name} and another table, view, or enum are both ${key} in TypeScript`,
			);
		names.add(key);
		return key;
	};
	const parts: string[] = [];
	for (const { name, values } of [...enums].sort(byName)) {
		used.add("pgEnum");
		const key = enumNames.get(name) ?? "";
		// The values as an object, so app code can say TradeStatus.Booked, and a type of the same name
		const object = key.charAt(0).toUpperCase() + key.slice(1);
		if (names.has(object))
			throw new Error(
				`${name} and another enum are both ${object} in TypeScript`,
			);
		names.add(object);
		const members = values
			.map((value) => `\t${keyOf(value, true)}: ${JSON.stringify(value)},`)
			.join("\n");
		parts.push(
			`export const ${object} = {\n${members}\n} as const;\nexport type ${object} = (typeof ${object})[keyof typeof ${object}];\n\nexport const ${key} = pgEnum(${JSON.stringify(name)}, ${object});`,
		);
	}
	const relation = (
		{ name, columns, compositeKey }: Relation,
		builder: string,
		suffix: string,
	): string => {
		const key = claim(name);
		used.add(builder);
		const body = columns
			.map((column) => write(name, column, enumNames, used))
			.join("\n");
		const note = compositeKey
			? `// ${name} has a composite primary key (${compositeKey.join(", ")}), which pull can't write yet\n`
			: "";
		return `${note}export const ${key} = ${builder}(${JSON.stringify(name)}, {\n${body}\n})${suffix};`;
	};
	for (const table of [...tables].sort(byName))
		parts.push(relation(table, "pgTable", ""));
	for (const view of [...views].sort(byName))
		parts.push(relation(view, "pgView", ".existing()"));
	const header =
		"// Written by `colada pull`, from the databases. Don't edit it by hand.";
	return `${header}\n${[imports(used), ...parts].join("\n\n")}\n`;
}

// Reads the tables and enums from Postgres and the views from Materialize, and writes them as Drizzle
export async function pull(
	postgres: string,
	materialize: string,
): Promise<string> {
	const { tables, enums } = await readPostgres(postgres);
	return render(tables, enums, await readMaterialize(materialize));
}
