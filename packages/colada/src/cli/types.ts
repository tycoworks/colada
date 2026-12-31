// Checks the types of an app and its config, which Node and the bundler both ignore
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TSCONFIG = "tsconfig.json";
// The command of the TypeScript the app has installed. Every version has it, while version 7 has a new API.
const TSC = fileURLToPath(
	new URL("bin/tsc", import.meta.resolve("typescript/package.json")),
);
// Checks the types and writes nothing. The other settings only matter to an app that TypeScript compiles, and some of
// them don't allow a list of two files.
const ONLY_CHECK = {
	noEmit: true,
	composite: false,
	declarationMap: false,
	emitDeclarationOnly: false,
	incremental: false,
	rootDir: null,
};

// Stops the build. TypeScript has already printed each mistake by then.
export class TypeCheckError extends Error {}

// Throws if TypeScript finds a mistake in the app's file, the config's file, or anything they import
export function checkTypes(app: string, config: string): void {
	const project = writeProject(findTsconfig(app), [app, config]);
	try {
		runTsc(project);
	} finally {
		rmSync(project);
	}
}

// The nearest tsconfig.json to a file, in its folder or one above
function findTsconfig(file: string): string {
	let dir = dirname(resolve(file));
	while (!existsSync(join(dir, TSCONFIG))) {
		if (dir === dirname(dir)) {
			throw new Error(
				`There's no ${TSCONFIG} for ${file}. Add one to its folder, or to a folder above it.`,
			);
		}
		dir = dirname(dir);
	}
	return join(dir, TSCONFIG);
}

// Writes a tsconfig.json of our own, which lists the files and takes its settings from the app's, since tsc can't be
// given both. It goes beside the app's, because TypeScript looks for packages of types from there.
function writeProject(tsconfig: string, files: string[]): string {
	const project = `${tsconfig}.${randomUUID()}.tmp`;
	const settings = {
		extends: tsconfig,
		compilerOptions: ONLY_CHECK,
		files: files.map((file) => resolve(file)),
		// Without this, it takes the app's
		include: [],
	};
	writeFileSync(project, JSON.stringify(settings));
	return project;
}

function runTsc(project: string): void {
	const { status, signal, error } = spawnSync(
		process.execPath,
		[TSC, "--project", project],
		// tsc prints mistakes to standard output, so this sends them to standard error
		{ stdio: ["ignore", process.stderr, process.stderr] },
	);
	if (status === null) {
		throw new Error("TypeScript didn't finish", { cause: error ?? signal });
	}
	if (status !== 0) {
		throw new TypeCheckError(
			"TypeScript found a mistake, so nothing was built",
		);
	}
}
