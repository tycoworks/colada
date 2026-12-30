#!/usr/bin/env node
// The colada command
import { Command } from "commander";
import { build } from "./build.ts";
import { TypeCheckError } from "./types.ts";

const CONFIG = "colada.config.ts";

interface BuildOptions {
	config: string;
	name: string;
}

const program = new Command("colada");

program
	.command("build")
	.description("Build an app for Kubernetes")
	.argument("<app>", "the app's file")
	.argument("<dir>", "the folder to build it in")
	.option("--config <file>", "the app's config file", CONFIG)
	.requiredOption("--name <name>", "the app's name")
	.action((app: string, dir: string, options: BuildOptions) =>
		build(app, options.config, dir, options.name),
	);

try {
	await program.parseAsync();
} catch (error) {
	if (error instanceof TypeCheckError) {
		// A stack trace would bury what TypeScript says
		program.error(error.message);
	}
	throw error;
}
