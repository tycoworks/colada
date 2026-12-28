import type { KnipConfig } from "knip";

export default {
	treatConfigHintsAsErrors: true,
	workspaces: {
		"examples/*": {
			// colada build reads the app's file, and writes the file that imports the worker
			entry: ["app.ts"],
			ignoreDependencies: ["@tycoworks/colada-worker"],
			// Programs of their own, which npm doesn't install
			ignoreBinaries: ["helm", "kubectl"],
		},
	},
} satisfies KnipConfig;
