// Reads what an app and its config declare from their files
import { check } from "@tycoworks/colada-common";
import type { App, Config } from "@tycoworks/colada-sdk";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";

const PORT = z.int().min(1).max(65535);
const LIMIT = z.int().positive();
// Checked for its protocol, since localhost:8080 alone is a URL too
const HTTP_URL = z.url({ protocol: /^https?$/ });

const CONFIG: z.ZodType<Config> = z.strictObject({
	database: z
		.strictObject({
			host: z.string().min(1),
			port: PORT,
			user: z.string().min(1),
			name: z.string().min(1),
			passwordSecret: z.string().min(1),
			maxQueries: LIMIT,
			maxSubscriptions: LIMIT,
			connectionTimeoutMs: LIMIT,
		})
		.optional(),
	engine: z
		.strictObject({
			url: HTTP_URL,
			port: PORT,
			retentionDays: LIMIT,
			handlerTimeoutMs: LIMIT,
		})
		.optional(),
	gateway: z.strictObject({ port: PORT, ui: z.boolean() }).optional(),
	triggers: z.strictObject({ heartbeatMs: LIMIT }).optional(),
});

// The build has already checked the app's types, so nothing here does
export function readApp(file: string): Promise<App> {
	return readDefault(file, z.custom<App>());
}

export function readConfig(file: string): Promise<Config> {
	return readDefault(file, CONFIG);
}

// Reads what a file exports, or stops with an error that names each mistake
async function readDefault<T>(file: string, type: z.ZodType<T>): Promise<T> {
	const exports: unknown = await import(pathToFileURL(resolve(file)).href);
	return check(z.object({ default: type }), exports, file).default;
}
