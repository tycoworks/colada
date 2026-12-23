// The command line, which loads an app from its file, then runs it or builds it
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { Command } from "commander";
import { createJiti } from "jiti";
import { pull } from "./build/pull.ts";
import { relationsIn, schema } from "./build/reads.ts";
import { serve } from "./connectors/serve.ts";
import type { Config } from "./config.ts";
import type { App } from "./core/index.ts";

// What a file exports by default, such as an app or its config. jiti loads it, so the file can be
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

// The package's version, from its package.json, one folder up from both src/ and dist/
const { version } = JSON.parse(
	readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

const program = new Command("colada").version(version);

program
	.command("serve")
	.description("Serve an app's operations")
	.argument("<app>", "the file that exports the app")
	.action(async (file: string) => {
		await serve(await load<App>(file));
	});

// Writes the files each part of the stack reads before the app runs. Today that's the schema.yaml
// tycostream serves the app's reads from.
program
	.command("build")
	.description("Write the files that the stack's parts read before an app runs")
	.argument("<app>", "the file that exports the app")
	.argument("<dir>", "the folder to write them to")
	.option("--config <file>", "the app's config", "colada.config.ts")
	.action(async (file: string, dir: string, options: { config: string }) => {
		const app = await load<App>(file);
		// The schema file's path is from the config's folder
		const config = await load<Config>(options.config);
		const relations = relationsIn(
			await loadAll(join(dirname(options.config), config.schema)),
		);
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "schema.yaml"), schema(app, relations));
	});

// Writes Drizzle code for the tables, views, and enums in the databases the app's config names
program
	.command("pull")
	.description(
		"Write Drizzle code for the tables, views, and enums in the app's databases",
	)
	.argument(
		"<dir>",
		"the folder to write primary.ts, views.ts, and enums.ts to",
	)
	.option("--config <file>", "the app's config", "colada.config.ts")
	.action(async (dir: string, options: { config: string }) => {
		const { primary, replica } = await load<Config>(options.config);
		const files = await pull(primary, replica);
		mkdirSync(dir, { recursive: true });
		for (const [name, code] of Object.entries(files))
			writeFileSync(join(dir, name), code);
	});

await program.parseAsync();
