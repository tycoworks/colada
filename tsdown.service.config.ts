// How a service is bundled for its image, which each service's own tsdown.config.ts uses
import { defineConfig } from "tsdown";

export default defineConfig({
	// The bundle holds every package the service uses, so its image needs only Node
	deps: {
		alwaysBundle: /./,
		// Without this, each build suggests listing the packages by name
		onlyBundle: false,
	},
	// A service is an app, which nothing imports, so it needs no type declarations
	dts: false,
	entry: ["src/main.ts"],
});
