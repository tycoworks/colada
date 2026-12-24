// colada build: copies the template to a folder, writes the files that come from the app, then bundles
// the worker
import assert from "node:assert/strict";
import { cp, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { build as bundle } from "rolldown";

// The files that are the same for every app: the Dockerfile and the chart's templates
const TEMPLATE = new URL("../../template", import.meta.url);
// The files written for each app, by their paths in the folder. The Dockerfile copies the bundle.
const MAIN = "main.ts";
const BUNDLE = "main.mjs";
const CHART = "chart/Chart.yaml";
const VALUES = "chart/values.yaml";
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
	await writeFile(
		join(dir, VALUES),
		values(portOf(await import(pathToFileURL(resolve(app)).href))),
	);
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

// The chart's values: the image and the RestateCluster, which the deploy sets, and the port the app
// declares
function values(port: number): string {
	return `# The worker's image, built from the Dockerfile beside this chart
image: ""
# The port Restate calls the worker on
port: ${port}
restate:
  # The RestateCluster the worker registers with
  cluster: ""
`;
}

// The port the app declares, from its file's default export
function portOf(file: unknown): number {
	assert(
		typeof file === "object" && file !== null && "default" in file,
		"The app's file has no default export",
	);
	const app = file.default;
	assert(
		typeof app === "object" &&
			app !== null &&
			"port" in app &&
			typeof app.port === "number",
		"The app declares no port",
	);
	return app.port;
}

// The app's path from the folder main.ts goes in, as an import names it
function importPath(app: string, dir: string): string {
	const path = relative(dir, app).split(sep).join("/");
	return path.startsWith("../") ? path : `./${path}`;
}
