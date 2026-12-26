import { defineConfig } from "tsdown";

export default defineConfig({
	// The bundle holds every package the connector uses, so its image needs only Node
	deps: {
		alwaysBundle: /./,
		// Without this, each build suggests listing the packages by name
		onlyBundle: false,
	},
	// The connector is an app, which nothing imports, so it needs no type declarations
	dts: false,
	entry: ["src/main.ts"],
});
