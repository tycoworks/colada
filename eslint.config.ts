import eslint from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

// What a layer can't import, unless its row below lists it
const RESTRICTED = ["**/../*", "@restatedev/**", "graphql", "@graphql-*/**"];

// What each layer can import from the files and folders beside it, and from Restate and GraphQL
const LAYERS = {
	"packages/worker/src/core": [],
	"packages/worker/src/app": ["../core", "../metrics.ts"],
	"packages/worker/src/platforms": ["../core", "@restatedev/**"],
	"packages/connector/src/database": [],
	"packages/connector/src/api": ["../database"],
	"packages/connector/src/platforms": ["../database"],
	"packages/gateway/src/config": ["graphql"],
	"packages/gateway/src/database": [],
	"packages/gateway/src/nesting": ["../config", "../database"],
	"packages/gateway/src/api": [
		"../config",
		"../database",
		"../nesting",
		"graphql",
		"@graphql-*/**",
	],
	"packages/sdk/src/config": [],
	"packages/sdk/src/adapters": ["../config"],
	"packages/sdk/src/app": [],
};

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
	// Only the worker's platforms use Restate. A later block replaces this one's patterns.
	{
		files: ["packages/worker/**"],
		rules: {
			"no-restricted-imports": ["error", { patterns: ["@restatedev/**"] }],
		},
	},
	// Only the connector's main and the worker's index choose a platform
	{
		files: ["packages/{connector,gateway,worker}/src/*.ts"],
		ignores: ["packages/connector/src/main.ts", "packages/worker/src/index.ts"],
		rules: {
			"no-restricted-imports": [
				"error",
				{ patterns: ["**/platforms/**", ...RESTRICTED] },
			],
		},
	},
	Object.entries(LAYERS).map(([layer, allowed]) => ({
		files: [`${layer}/**`],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [...RESTRICTED, ...allowed.map((path) => `!${path}`)],
				},
			],
		},
	})),
);
