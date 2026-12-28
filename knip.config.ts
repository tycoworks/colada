import type { KnipConfig } from "knip";

export default {
	treatConfigHintsAsErrors: true,
	// Programs of their own, which npm doesn't install
	ignoreBinaries: ["helm", "kubectl"],
	workspaces: {
		"examples/*": {
			// colada build reads the app's file
			entry: ["app.ts"],
			// Only the file that colada build writes imports it
			ignoreDependencies: ["@tycoworks/colada-worker"],
		},
	},
} satisfies KnipConfig;
