import type { Config } from "prettier";

export default {
	useTabs: true,
	// The width of a code block on the docs site
	overrides: [{ files: "docs/examples/*.ts", options: { printWidth: 72 } }],
} satisfies Config;
