import { defineConfig } from "tsdown";

export default defineConfig({
	entry: [
		"src/index.ts",
		"src/cli/index.ts",
		"src/worker/index.ts",
		"src/adapters/materialize.ts",
		"src/adapters/postgres.ts",
		"src/adapters/restate/index.ts",
	],
	unbundle: true,
});
