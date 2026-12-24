// Builds the hello example, then runs its bundle until it says hello
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { promisify } from "node:util";

const EXAMPLE = "examples/hello";
const BUILD = join(EXAMPLE, "build");

await test(
	"the hello example's worker says hello",
	{ timeout: 10_000 },
	async (t) => {
		await promisify(execFile)("node", [
			"dist/cli/index.mjs",
			"build",
			join(EXAMPLE, "app.ts"),
			BUILD,
			"--name",
			"hello",
		]);
		const worker = spawn("node", [join(BUILD, "main.mjs")]);
		t.after(() => worker.kill());
		const lines = createInterface({ input: worker.stdout })[
			Symbol.asyncIterator
		]();
		assert.deepEqual(await lines.next(), { done: false, value: "hello world" });
	},
);
