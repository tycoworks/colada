// The worker, which runs the app's mutations: the files for its image, and its place in the chart
import { mkdir, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { build as bundle } from "rolldown";
import { addService } from "./chart.ts";
import { copyTemplate } from "./template.ts";

const MAIN = "main.ts";
// The Dockerfile copies the bundle by this name
const BUNDLE = "main.mjs";

// The bundle holds the worker, the app, and every package they import, so the image needs only Node
export async function bundleWorker(
	app: string,
	dir: string,
	name: string,
): Promise<void> {
	await mkdir(dir, { recursive: true });
	await writeFile(join(dir, MAIN), main(name, importPath(app, dir)));
	await bundle({
		input: join(dir, MAIN),
		platform: "node",
		output: { file: join(dir, BUNDLE), format: "esm" },
	});
	await copyTemplate("Dockerfile", dir);
}

export async function addWorker(chart: string, port: number): Promise<void> {
	await addService(chart, "worker.yaml", values(port));
}

// Starts the worker on the app, under its name
function main(name: string, app: string): string {
	return `// Written by colada build, to start the worker
import { start } from "@tycoworks/colada-worker";
import app from "${app}";

await start(${JSON.stringify(name)}, app);
`;
}

// The app's path from the folder main.ts goes in, as an import names it
function importPath(app: string, dir: string): string {
	const path = relative(dir, app).split(sep).join("/");
	return path.startsWith("../") ? path : `./${path}`;
}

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
