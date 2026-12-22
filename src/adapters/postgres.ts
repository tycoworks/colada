// Postgres, as an app's record database
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { RecordDatabase } from "../core/index.ts";
import { select } from "./select.ts";

// drizzle-kit reads the URL from the environment, so it stays off the command line
const config = `export default {
	dialect: "postgresql",
	out: "./out",
	dbCredentials: { url: process.env.COLADA_POSTGRES_URL },
};
`;

// Drizzle code for the tables and enums, as drizzle-kit writes it. drizzle-kit only pulls from its
// command line, so this runs it in a folder of its own and keeps the schema it writes.
function drizzleKit(url: string): string {
	const folder = mkdtempSync(join(tmpdir(), "colada-pull-"));
	try {
		writeFileSync(join(folder, "drizzle.config.mjs"), config);
		const bin = join(
			dirname(createRequire(import.meta.url).resolve("drizzle-kit")),
			"bin.cjs",
		);
		const run = spawnSync(
			process.execPath,
			[bin, "pull", "--config", "drizzle.config.mjs"],
			{
				cwd: folder,
				env: { ...process.env, COLADA_POSTGRES_URL: url },
				encoding: "utf8",
			},
		);
		if (run.status !== 0)
			throw new Error(
				`drizzle-kit couldn't pull from Postgres:\n${run.stdout}${run.stderr}`,
			);
		return readFileSync(join(folder, "out", "schema.ts"), "utf8");
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

// Each enum's values, in order
async function enums(url: string): Promise<Record<string, string[]>> {
	const rows = await select<{ name: string; value: string }>(
		"Postgres",
		url,
		`select t.typname as name, e.enumlabel as value
			from pg_type t
			join pg_enum e on e.enumtypid = t.oid
			join pg_namespace n on n.oid = t.typnamespace
			where n.nspname = 'public'
			order by t.typname, e.enumsortorder`,
	);
	const values: Record<string, string[]> = {};
	for (const { name, value } of rows) (values[name] ??= []).push(value);
	return values;
}

// The database at this URL
export function postgres(url: string): RecordDatabase {
	return {
		pull: async () => ({
			code: drizzleKit(url),
			views: [],
			enums: await enums(url),
			copies: {},
		}),
	};
}
