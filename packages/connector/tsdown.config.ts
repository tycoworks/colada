import { defineConfig } from "tsdown";

export default defineConfig({
	// The connector is an app, which nothing imports, so it needs no type declarations
	dts: false,
	entry: ["src/main.ts"],
});
