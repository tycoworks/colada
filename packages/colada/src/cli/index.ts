#!/usr/bin/env node
// The colada command
import { Command } from "commander";
import { build, DIR } from "./build.ts";
import { TypeCheckError } from "./types.ts";

const CONFIG = "colada.config.ts";

interface BuildOptions {
	config: string;
}

const program = new Command("colada");

program
	.command("build")
	.description(`Build an app for Kubernetes, in ${DIR}`)
	.argument("<app>", "the app's file")
	.option("--config <file>", "the app's config file", CONFIG)
	.action((app: string, options: BuildOptions) => build(app, options.config));

try {
	await program.parseAsync();
} catch (error) {
	if (error instanceof TypeCheckError) {
		// A stack trace would bury what TypeScript says
		program.error(error.message);
	}
	throw error;
}
