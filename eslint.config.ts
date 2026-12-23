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
	// The layers. App code imports only the package's root, src/index.ts, and names the adapters in its
	// config. The SDK builds on the core, through its entry, and never touches Restate. The core holds no
	// engine and never reaches up, and neither the core nor the SDK imports an adapter. The CLI and the
	// worker sit on top, and neither imports the other.
	{
		files: ["src/sdk/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						{
							group: ["**/adapters/**", "**/cli/**", "**/worker/**"],
							message: "The SDK builds on the core only.",
						},
						{
							group: ["**/core/*", "!**/core/index.ts"],
							message: "The SDK reaches the core through src/core/index.ts.",
						},
						{
							group: ["@restatedev/*"],
							message: "Restate stays in its adapter.",
						},
					],
				},
			],
		},
	},
	{
		files: ["src/core/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						{
							group: ["**/sdk/**", "**/cli/**", "**/worker/**"],
							message: "The core never imports the layers above it.",
						},
						{
							group: ["**/adapters/**"],
							message:
								"The config names the adapters, so the core never imports one.",
						},
						{
							group: ["@restatedev/*"],
							message:
								"The core holds no engine. Restate stays in its adapter.",
						},
					],
				},
			],
		},
	},
	{
		files: ["src/cli/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						{
							group: ["**/adapters/**"],
							message:
								"The app's config names the adapters, so the CLI never imports one.",
						},
						{
							group: ["**/sdk/**", "**/worker/**"],
							message: "The CLI builds on the core.",
						},
						{
							group: ["**/core/*", "!**/core/index.ts"],
							message: "The CLI reaches the core through src/core/index.ts.",
						},
					],
				},
			],
		},
	},
	{
		files: ["src/worker/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						{
							group: ["**/adapters/**"],
							message:
								"The app's config names the adapters, so the worker never imports one.",
						},
						{
							group: ["**/sdk/**", "**/cli/**"],
							message: "The worker builds on the core.",
						},
						{
							group: ["**/core/*", "!**/core/index.ts"],
							message: "The worker reaches the core through src/core/index.ts.",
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
							group: ["**/sdk/**", "**/cli/**", "**/worker/**"],
							message: "An adapter builds on the core.",
						},
						{
							group: ["**/core/*", "!**/core/index.ts"],
							message: "An adapter reaches the core through src/core/index.ts.",
						},
					],
				},
			],
		},
	},
);
