import eslint from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
	globalIgnores(
		["**/dist", "**/build", "**/node_modules", "pnpm-lock.yaml"],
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
);
