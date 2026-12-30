// The files for the worker's image, which is the app's own since it holds the app's code
import { copyFile, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build as bundle } from "rolldown";

// The worker's Dockerfile, which colada's build copies here from the worker's package
const DOCKERFILE = new URL("../Dockerfile", import.meta.url);
// Where the worker is, since colada has it installed, and the app might not
const WORKER = fileURLToPath(import.meta.resolve("@tycoworks/colada-worker"));
const MAIN = "main.ts";
// The Dockerfile copies the bundle by this name
const BUNDLE = "main.mjs";

// The bundle holds the worker, the app, and every package they import, so the image needs only Node
export async function bundleWorker(app: string, dir: string): Promise<void> {
	await writeFile(join(dir, MAIN), main(importPath(app, dir)));
	await bundle({
		// The whole path, since the bundler can't find a relative one that starts with a dot
		input: resolve(dir, MAIN),
		platform: "node",
		resolve: { alias: { "@tycoworks/colada-worker": WORKER } },
		output: { file: join(dir, BUNDLE), format: "esm" },
	});
	await copyFile(DOCKERFILE, join(dir, "Dockerfile"));
}

// Starts the worker on the app
function main(app: string): string {
	return `// Written by colada build, to start the worker
import { start } from "@tycoworks/colada-worker";
import app from "${app}";

await start(app);
`;
}

// The app's path from the folder main.ts goes in, as an import names it
function importPath(app: string, dir: string): string {
	return relative(dir, app).split(sep).join("/");
}
