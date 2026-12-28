import { defineConfig } from "tsdown";

export default defineConfig({
	copy: "../../LICENSE-*",
	entry: ["src/index.ts"],
	unbundle: true,
});
