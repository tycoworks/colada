import type { KnipConfig } from "knip";

export default {
	treatConfigHintsAsErrors: true,
	// Programs of their own, which npm doesn't install
	ignoreBinaries: ["helm", "kubectl"],
	workspaces: {
		"examples/*": {
			// colada build reads these files
			entry: ["app.ts", "colada.config.ts"],
		},
		docs: {
			// The pages show these files
			entry: ["examples/*.ts"],
		},
	},
} satisfies KnipConfig;
