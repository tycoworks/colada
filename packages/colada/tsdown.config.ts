import { defineConfig } from "tsdown";

export default defineConfig({
	copy: [
		"../../LICENSE-*",
		// What colada build gives an app for its worker's image
		"../worker/Dockerfile",
	],
	entry: ["src/index.ts", "src/cli/index.ts"],
	unbundle: true,
});
