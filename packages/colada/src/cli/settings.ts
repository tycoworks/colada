// The settings an app declares, checked as they're read from its file
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PgView } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { Database } from "../core/database.ts";
import type { Views } from "./schema.ts";

// What the build takes from the app
export interface Settings extends Views {
	// The port a worker listens on, for Restate. Without one, there's no worker.
	port?: number;
	database?: Database;
}

const PORT = z.int().min(1).max(65535);
const LIMIT = z.int().positive();
const VIEWS = z.record(z.string(), z.instanceof(PgView)).default({});

// The app's file, whose types nothing has checked by the time it's built
const APP_FILE: z.ZodType<{ default: Settings }> = z.object({
	default: z.object({
		port: PORT.optional(),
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
		queries: VIEWS,
		subscriptions: VIEWS,
	}),
});

// Reads the settings, or stops with an error that names each wrong one
export async function readSettings(app: string): Promise<Settings> {
	const file: unknown = await import(pathToFileURL(resolve(app)).href);
	const { success, data, error } = APP_FILE.safeParse(file);
	if (!success) {
		throw new Error(`${app} has a wrong setting\n${z.prettifyError(error)}`);
	}
	return data.default;
}
