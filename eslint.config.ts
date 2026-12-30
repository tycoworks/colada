import eslint from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
	globalIgnores(
		["**/dist", "**/build", "**/.colada", "**/node_modules", "pnpm-lock.yaml"],
		"Global Ignores",
	),
	{ linterOptions: { reportUnusedDisableDirectives: "error" } },
	{
		extends: [
			eslint.configs.recommended,
			tseslint.configs.strictTypeChecked,
			tseslint.configs.stylisticTypeChecked,
		],
		files: ["**/*.{js,ts}"],
		languageOptions: {
			parserOptions: {
				projectService: {
					allowDefaultProject: ["*.config.*s"],
				},
			},
		},
		rules: {
			// A count in an error message reads plainly as a number
			"@typescript-eslint/restrict-template-expressions": [
				"error",
				{ allowNumber: true },
			],
			// A loop that runs for as long as the process does reads plainly as while (true)
			"@typescript-eslint/no-unnecessary-condition": [
				"error",
				{ allowConstantLoopConditions: "only-allowed-literals" },
			],
		},
	},
	// The gateway's layers are api, then nesting, then database. None imports from one above it, and only api uses
	// GraphQL. The database layer reads views, and doesn't know the sources they're served as.
	{
		files: ["packages/gateway/src/nesting/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{ patterns: ["**/api/**", "graphql", "@graphql-*/**"] },
			],
		},
	},
	{
		files: ["packages/gateway/src/database/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						"**/api/**",
						"**/nesting/**",
						"**/config/**",
						"graphql",
						"@graphql-*/**",
					],
				},
			],
		},
	},
	// The worker's layers are app, core, and platforms. The app layer is built on core, and core never imports from it.
	// Neither imports from platforms, which does what core asks for through an interface. Only platforms uses Restate.
	// The index connects them all. A later block replaces an earlier one's patterns, so each one lists Restate.
	{
		files: ["packages/worker/**"],
		ignores: ["packages/worker/src/platforms/**"],
		rules: {
			"no-restricted-imports": ["error", { patterns: ["@restatedev/**"] }],
		},
	},
	{
		files: ["packages/worker/src/app/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{ patterns: ["**/platforms/**", "@restatedev/**"] },
			],
		},
	},
	{
		files: ["packages/worker/src/core/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{ patterns: ["**/platforms/**", "**/app/**", "@restatedev/**"] },
			],
		},
	},
	// Only the connector's main picks the database. Nothing else imports from platforms, where each database's code is.
	{
		files: ["packages/connector/src/**"],
		ignores: [
			"packages/connector/src/main.ts",
			"packages/connector/src/platforms/**",
		],
		rules: {
			"no-restricted-imports": ["error", { patterns: ["**/platforms/**"] }],
		},
	},
);
