import eslint from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
	globalIgnores(["dist", "node_modules", "pnpm-lock.yaml"], "Global Ignores"),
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
					allowDefaultProject: ["*.config.*s", "bin/index.js"],
				},
			},
		},
		rules: {
			// A count in an error message reads plainly as a number
			"@typescript-eslint/restrict-template-expressions": [
				"error",
				{ allowNumber: true },
			],
		},
	},
	// The layers. App code imports only the package's root, src/index.ts, and its config names the
	// adapters. The SDK builds on the core, through its entry, and never touches Restate. The core never
	// reaches up, and neither the core nor the SDK imports an adapter.
	{
		files: ["src/sdk/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						{
							group: [
								"**/adapters/**",
								"**/connectors/**",
								"**/build/**",
								"**/cli.ts",
							],
							message: "The SDK builds on the core only.",
						},
						{
							group: ["../core/*", "!../core/index.ts"],
							message: "The SDK reaches the core through src/core/index.ts.",
						},
						{
							group: ["@restatedev/*"],
							message: "Restate stays under the core.",
						},
					],
				},
			],
		},
	},
	{
		files: ["src/core/**", "src/connectors/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						{
							group: ["**/sdk/**", "**/build/**", "**/cli.ts"],
							message: "The core never imports the layers above it.",
						},
						{
							group: ["**/adapters/**"],
							message:
								"The config names the adapters, so the core never imports one.",
						},
					],
				},
			],
		},
	},
	{
		files: ["src/adapters/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						{
							group: [
								"**/sdk/**",
								"**/build/**",
								"!../build/pull.ts",
								"**/cli.ts",
								"**/connectors/**",
							],
							message: "An adapter builds on the core, and on what pull reads.",
						},
						{
							group: ["../core/*", "!../core/index.ts"],
							message: "An adapter reaches the core through src/core/index.ts.",
						},
					],
				},
			],
		},
	},
);
