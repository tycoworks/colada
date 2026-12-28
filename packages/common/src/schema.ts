// Reads schema.yaml, and checks its shape. views.ts checks that the names in its sources match up.
import { readFileSync } from "node:fs";
import { parseDocument } from "yaml";
import { z } from "zod";

// How callers can read a view
export const Operation = {
	Query: "query",
	Subscription: "subscription",
} as const;
export type Operation = (typeof Operation)[keyof typeof Operation];

const Name = z.string().min(1);

// What schema.yaml can hold. A key it doesn't know is a mistake, such as a misspelled one.
const Schema = z.strictObject({
	enums: optionalMapping(z.array(z.string()).min(1)),
	// The tables and views the app can read
	sources: mapping(
		z.strictObject({
			// Without one, the view is wherever the connector's login looks first
			schema: Name.optional(),
			primary_key: Name,
			// Each column's type, which is a Postgres type or one of the enums
			columns: mapping(Name),
			// The column of another source that each column references
			foreign_keys: optionalMapping(
				z.strictObject({ source: Name, column: Name }),
			),
		}),
	),
	// The names callers use
	api: mapping(
		z.strictObject({
			source: Name,
			serve: z.array(z.enum(Operation)).min(1),
		}),
	).refine((names) => names.size > 0, "Expected at least one name"),
});
export type Schema = z.infer<typeof Schema>;

export function readSchema(path: string): Schema {
	return parseSchema(readFileSync(path, "utf8"), path);
}

// Throws with every problem in the file's shape, and the file's name
export function parseSchema(text: string, file: string): Schema {
	const { data, error } = Schema.safeParse(parseYaml(text, file));
	if (error) {
		throw new Error(`${file} isn't valid\n${z.prettifyError(error)}`);
	}
	return data;
}

function parseYaml(text: string, file: string): unknown {
	const document = parseDocument(text);
	if (document.errors.length > 0) {
		const problems = document.errors.map(({ message }) => message);
		throw new Error(`${file} isn't YAML\n${problems.join("\n")}`);
	}
	return document.toJS();
}

// A mapping from names, such as a view's columns
function mapping<T extends z.ZodType>(value: T) {
	return z
		.record(z.string(), value)
		.transform((entries) => new Map(Object.entries(entries)));
}

// YAML reads a key with nothing after it as null
function optionalMapping<T extends z.ZodType>(value: T) {
	return z.preprocess((entries) => entries ?? {}, mapping(value));
}
