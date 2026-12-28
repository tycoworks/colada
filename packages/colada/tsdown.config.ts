import { defineConfig } from "tsdown";

export default defineConfig({
	copy: [
		"../../LICENSE-*",
		// What colada build gives an app for each service, which the service's own package holds
		{ from: "../worker/Dockerfile" },
		{ from: "../worker/chart", to: "dist/charts", rename: "worker" },
		{ from: "../connector/chart", to: "dist/charts", rename: "connector" },
		{ from: "../gateway/chart", to: "dist/charts", rename: "gateway" },
	],
	entry: ["src/index.ts", "src/cli/index.ts"],
	unbundle: true,
});
