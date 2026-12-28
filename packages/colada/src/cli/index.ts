#!/usr/bin/env node
// The command line, which writes what a cluster needs to run an app. It never runs the app.
import { Command } from "commander";
import { build } from "./build.ts";

interface BuildOptions {
	name: string;
}

const program = new Command("colada");

program
	.command("build")
	.description("Write the files that run an app on Kubernetes")
	.argument("<app>", "the file that exports the app")
	.argument("<dir>", "the folder to write them to")
	.requiredOption(
		"--name <name>",
		"the app's name, which clients use to call its mutations",
	)
	.action((app: string, dir: string, options: BuildOptions) =>
		build(app, dir, options.name),
	);

await program.parseAsync();
