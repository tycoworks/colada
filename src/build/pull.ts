// The files `colada pull` writes, from the databases the app's config names: the primary's tables and
// enums, the replica's views, and each enum's values as an object
import type * as pgCore from "drizzle-orm/pg-core";

// A view's column: its name, the drizzle-orm/pg-core builder for its type, which TypeScript checks
// Drizzle has, the options that builder takes, and whether it can be null
export interface Column {
	name: string;
	builder: keyof typeof pgCore;
	options?: Record<string, string | boolean>;
	notNull: boolean;
}

export interface View {
	name: string;
	columns: Column[];
}

// What pull gets from a database. code is Drizzle code a tool already wrote, such as drizzle-kit for
// Postgres. views are views colada writes as Drizzle code itself. copies are the tables it copies from
// another database, each by the name it has there.
export interface Pulled {
	code: string;
	views: View[];
	enums: Record<string, string[]>;
	copies: Record<string, string>;
}

// A database pull reads, through its adapter
export interface Database {
	pull: () => Promise<Pulled>;
}

// Words TypeScript keeps for itself, which can't be exports
const reserved = new Set(
	"break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static await implements interface package private protected public arguments eval".split(
		" ",
	),
);

// A database's name in TypeScript: snake_case becomes camelCase
function camel(name: string): string {
	return name.replace(/_([a-z0-9])/g, (_, letter: string) =>
		letter.toUpperCase(),
	);
}

// A database's name as an export, which has to be one TypeScript allows
function exportName(name: string): string {
	const key = camel(name);
	if (!/^[A-Za-z_$][\w$]*$/.test(key) || reserved.has(key))
		throw new Error(`${name} can't be an export name (${key})`);
	return key;
}

// A key in an object, quoted if it isn't a plain identifier
function keyName(key: string): string {
	return /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
}

function header(from: string): string {
	return `// Written by \`colada pull\`, from ${from}. Don't edit it by hand.\n`;
}

// A list in a sentence, with an Oxford comma
function listed(items: string[]): string {
	if (items.length < 3) return items.join(" and ");
	return `${items.slice(0, -1).join(", ")}, and ${items.at(-1) ?? ""}`;
}

// The primary's tables the replica copies, so a read of one can go to either
function copied(copies: Pulled["copies"]): string {
	const names = Object.entries(copies).map(([copy, table]) =>
		copy === table ? copy : `${table} (as ${copy})`,
	);
	return names.length
		? `// It copies the primary's ${listed(names)}, so reads of those can go here too.\n`
		: "";
}

// A column as Drizzle code. It passes its name, as drizzle-kit writes the primary's columns.
function column({ name, builder, options, notNull }: Column): string {
	const settings =
		options &&
		`{ ${Object.entries(options)
			.map(([key, value]) => `${keyName(key)}: ${JSON.stringify(value)}`)
			.join(", ")} }`;
	const args = [JSON.stringify(name), settings].filter(Boolean).join(", ");
	return `\t${keyName(camel(name))}: ${builder}(${args})${notNull ? ".notNull()" : ""},`;
}

// The views as Drizzle's views of what's already there
function views(found: View[]): string {
	const used = new Set([
		"pgView",
		...found.flatMap(({ columns }) => columns.map((c) => c.builder)),
	]);
	const imports = `import {\n${[...used]
		.sort((a, b) => a.localeCompare(b))
		.map((name) => `\t${name},`)
		.join("\n")}\n} from "drizzle-orm/pg-core";`;
	const parts = found.map(
		({ name, columns }) =>
			`export const ${exportName(name)} = pgView(${JSON.stringify(name)}, {\n${columns.map(column).join("\n")}\n}).existing();`,
	);
	return `${[imports, ...parts].join("\n\n")}\n`;
}

// Each enum's values as an object, so app code can say TradeStatus.Booked, and a type of the same name
function enums(found: Pulled["enums"]): string {
	const parts = Object.entries(found)
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([name, values]) => {
			const key = exportName(name);
			const object = key.charAt(0).toUpperCase() + key.slice(1);
			const members = values
				.map((value) => `\t${keyName(value)}: ${JSON.stringify(value)},`)
				.join("\n");
			return `export const ${object} = {\n${members}\n} as const;\nexport type ${object} = (typeof ${object})[keyof typeof ${object}];`;
		});
	return `${header("the primary's enums")}${parts.join("\n\n")}\n`;
}

// Each file's name and contents
export async function pull(
	primary: Database,
	replica: Database,
): Promise<Record<string, string>> {
	const fromPrimary = await primary.pull();
	const fromReplica = await replica.pull();
	return {
		"primary.ts": `${header("the primary")}${fromPrimary.code}`,
		"views.ts": `${header("the replica")}${copied(fromReplica.copies)}${views(fromReplica.views)}`,
		"enums.ts": enums(fromPrimary.enums),
	};
}
