// colada build: copies the template to a folder, writes the two files that name the app, then bundles
// the worker
import { cp, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { build as bundle } from "rolldown";

// The files that are the same for every app: the Dockerfile and most of the chart
const TEMPLATE = new URL("../../template", import.meta.url);
// The files written for each app, by their paths in the folder. The Dockerfile copies the bundle.
const MAIN = "main.ts";
const BUNDLE = "main.mjs";
const CHART = "chart/Chart.yaml";
// The chart's version, which changes when the chart's own files do
const CHART_VERSION = "0.1.0";

export async function build(
	app: string,
	dir: string,
	name: string,
): Promise<void> {
	await cp(TEMPLATE, dir, { recursive: true });
	await writeFile(join(dir, MAIN), main(name, importPath(app, dir)));
	await writeFile(join(dir, CHART), chart(name));
	// The bundle holds the worker, the app, and every package they import, so the image needs only Node
	await bundle({
		input: join(dir, MAIN),
		platform: "node",
		output: { file: join(dir, BUNDLE), format: "esm" },
	});
}

// Starts the worker on the app, under its name
function main(name: string, app: string): string {
	return `// Written by colada build, to start the worker
import { start } from "@tycoworks/colada/worker";
import app from "${app}";

await start(${JSON.stringify(name)}, app);
`;
}

function chart(name: string): string {
	return `apiVersion: v2
name: ${name}
version: ${CHART_VERSION}
`;
}

// The app's path from the folder main.ts goes in, as an import names it
function importPath(app: string, dir: string): string {
	const path = relative(dir, app).split(sep).join("/");
	return path.startsWith("../") ? path : `./${path}`;
}
