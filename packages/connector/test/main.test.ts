// Runs the connector as its container does, with a database that can't be reached
import { Code, createClient } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import { ConnectorService } from "@tycoworks/colada-protocol";
import getPort from "get-port";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { SCHEMA_PATH } from "./connector.ts";

const SQL = "select $1::text";
const PARAM = "private";

await test(
	"the log says when the connector starts and stops, and why a call failed",
	{ timeout: 10_000 },
	async () => {
		const port = await getPort();
		const connector = spawn("node", ["src/main.ts"], {
			env: {
				...process.env,
				CONNECTOR_PORT: String(port),
				SCHEMA_PATH,
				DATABASE_HOST: "127.0.0.1",
				DATABASE_PORT: "1",
				DATABASE_USER: "materialize",
				DATABASE_PASSWORD: "",
				DATABASE_NAME: "materialize",
				DATABASE_MAX_QUERIES: "1",
				DATABASE_MAX_SUBSCRIPTIONS: "1",
				DATABASE_CONNECTION_TIMEOUT_MS: "1000",
			},
		});
		const lines: string[] = [];
		const output = createInterface(connector.stdout);
		output.on("line", (line) => lines.push(line));
		await once(output, "line");

		const client = createClient(
			ConnectorService,
			createGrpcTransport({ baseUrl: `http://localhost:${String(port)}` }),
		);
		const params = [{ kind: { case: "stringValue" as const, value: PARAM } }];
		await assert.rejects(
			async () => {
				for await (const { rows } of client.query({ sql: SQL, params })) {
					assert.fail(`Got ${rows.length} rows`);
				}
			},
			{ code: Code.Unavailable },
		);
		connector.kill("SIGTERM");
		await once(connector, "close");

		assert.equal(connector.exitCode, 0);
		const entries = lines.map((line): unknown => JSON.parse(line));
		assert.partialDeepStrictEqual(entries, [
			{ msg: "Listening", port, views: ["positions"] },
			{ msg: "A call failed", sql: SQL },
			{ msg: "Stopping" },
		]);
		// The reason is the driver's own, and what the caller sent as a parameter stays out
		assert.match(lines[1], /ECONNREFUSED/);
		assert(!lines.join().includes(PARAM));
	},
);
