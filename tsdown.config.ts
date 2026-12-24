import { defineConfig } from "tsdown";

export default defineConfig({
	entry: ["src/index.ts", "src/cli/index.ts", "src/worker/index.ts"],
	unbundle: true,
});
