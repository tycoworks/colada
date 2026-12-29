import type { KnipConfig } from "knip";

export default {
	treatConfigHintsAsErrors: true,
	// Programs of their own, which npm doesn't install
	ignoreBinaries: ["helm", "kubectl"],
	workspaces: {
		"examples/*": {
			// colada build reads these files
			entry: ["app.ts", "colada.config.ts"],
			// Only the file that colada build writes imports it
			ignoreDependencies: ["@tycoworks/colada-worker"],
		},
	},
} satisfies KnipConfig;
