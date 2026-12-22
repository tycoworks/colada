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
	// The layers. App code imports only the package's root, src/index.ts. The SDK builds on the core,
	// through its entry, and never touches Restate. The core never reaches up.
	{
		files: ["src/sdk/**"],
		rules: {
			"no-restricted-imports": [
				"error",
				{
					patterns: [
						{
							group: ["**/connectors/**", "**/build/**", "**/cli.ts"],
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
					],
				},
			],
		},
	},
);
