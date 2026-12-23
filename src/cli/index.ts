// The command line, which loads an app from its file and writes what the stack needs to run it. It
// never runs the app.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { Command } from "commander";
import { createJiti } from "jiti";
import type { App } from "../core/index.ts";
import { relationsIn, schema } from "./tycostream.ts";
import { main } from "./worker.ts";

// What a file exports by default, such as an app. jiti loads it, so the file can be
// TypeScript, enums included.
async function load<T>(file: string): Promise<T> {
	return createJiti(import.meta.url).import<T>(resolve(file), {
		default: true,
	});
}

// Everything a file exports, such as the tables and relations in a schema file
async function loadAll(file: string): Promise<Record<string, unknown>> {
	return createJiti(import.meta.url).import<Record<string, unknown>>(
		resolve(file),
	);
}

// The package's version, from its package.json, two folders up from both src/cli/ and dist/cli/
const { version } = JSON.parse(
	readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as { version: string };

const program = new Command("colada").version(version);

// Writes the files the stack's parts need to run the app. Today that's the schema.yaml tycostream
// serves the app's reads from, and the main.ts the app's image runs to start the worker.
program
	.command("build")
	.description("Write the files that the stack's parts need to run an app")
	.argument("<app>", "the file that exports the app")
	.argument("<dir>", "the folder to write them to")
	.action(async (file: string, dir: string) => {
		const app = await load<App>(file);
		// The schema file's path is from the app file's folder
		const relations = relationsIn(
			await loadAll(join(dirname(file), app.config.schema)),
		);
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "schema.yaml"), schema(app, relations));
		writeFileSync(join(dir, "main.ts"), main(file, dir));
	});

await program.parseAsync();
