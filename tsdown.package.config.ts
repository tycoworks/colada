// How a package is built for npm, which each package's own tsdown.config.ts uses
import { defineConfig } from "tsdown";

export default defineConfig({
	copy: "../../LICENSE-*",
	entry: ["src/index.ts"],
	unbundle: true,
});
