// What an app and its config declare, checked as they're read from their files
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PgView } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { Config } from "../core/config.ts";
import type { Views } from "./schema.ts";

const PORT = z.int().min(1).max(65535);
const LIMIT = z.int().positive();
const VIEWS = z.record(z.string(), z.instanceof(PgView)).default({});

const APP: z.ZodType<Views> = z.strictObject({
	queries: VIEWS,
	subscriptions: VIEWS,
	mutations: z.record(z.string(), z.unknown()).optional(),
});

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
	engine: z.strictObject({ port: PORT }).optional(),
});

export function readApp(file: string): Promise<Views> {
	return readDefault(file, APP);
}

export function readConfig(file: string): Promise<Config> {
	return readDefault(file, CONFIG);
}

// Reads what a file exports, whose types nothing has checked by the time it's built, or stops with an error that names
// each mistake
async function readDefault<T>(file: string, type: z.ZodType<T>): Promise<T> {
	const exports: unknown = await import(pathToFileURL(resolve(file)).href);
	const { success, data, error } = z
		.object({ default: type })
		.safeParse(exports);
	if (!success) {
		throw new Error(`${file} has a mistake\n${z.prettifyError(error)}`);
	}
	return data.default;
}
