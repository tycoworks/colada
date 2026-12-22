// The command line, which loads an app from its file, then runs it or builds it
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Command } from "commander";
import { createJiti } from "jiti";
import { schema } from "./build/reads.ts";
import { serve } from "./connectors/serve.ts";
import type { App } from "./core/app.ts";

// The app a file exports by default. jiti loads it, so the file can be TypeScript, enums included.
async function load(file: string): Promise<App> {
	return createJiti(import.meta.url).import<App>(resolve(file), {
		default: true,
	});
}

const program = new Command("colada");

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

await program.parseAsync();
