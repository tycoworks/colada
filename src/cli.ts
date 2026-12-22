// The command line, which loads an app from its file, then runs it or builds it
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { Command } from "commander";
import { createJiti } from "jiti";
import { pull } from "./build/pull.ts";
import { schema } from "./build/reads.ts";
import { serve } from "./connectors/serve.ts";
import type { App } from "./core/index.ts";

// The app a file exports by default. jiti loads it, so the file can be TypeScript, enums included.
async function load(file: string): Promise<App> {
	return createJiti(import.meta.url).import<App>(resolve(file), {
		default: true,
	});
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
		await serve(await load(file));
	});

// Writes the files each part of the stack reads before the app runs. Today that's the schema.yaml
// tycostream serves the app's reads from.
program
	.command("build")
	.description("Write the files that the stack's parts read before an app runs")
	.argument("<app>", "the file that exports the app")
	.argument("<dir>", "the folder to write them to")
	.action(async (file: string, dir: string) => {
		const app = await load(file);
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, "schema.yaml"), schema(app));
	});

// Writes Drizzle code for the tables and enums in Postgres and the views in Materialize
program
	.command("pull")
	.description("Write Drizzle code for the tables and views in the databases")
	.argument("<file>", "the file to write, which it overwrites")
	.requiredOption("--postgres <url>", "the Postgres database to read")
	.requiredOption("--materialize <url>", "the Materialize instance to read")
	.action(
		async (
			file: string,
			options: { postgres: string; materialize: string },
		) => {
			const code = await pull(options.postgres, options.materialize);
			mkdirSync(dirname(resolve(file)), { recursive: true });
			writeFileSync(file, code);
		},
	);

await program.parseAsync();
