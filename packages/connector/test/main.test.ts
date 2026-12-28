// Runs the connector as its container does
import { Code, createClient } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import { ConnectorService } from "@tycoworks/colada-protocol";
import getPort from "get-port";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { options } from "./database.ts";

const SQL = "select $1::text";
const PARAM = "private";
const TRACE = "4bf92f3577b34da6a3ce929d0e0e4736";

// When to stop a connector that should have stopped by then
const LONGEST_RUN_MS = 30_000;

// A database that can't be reached
const UNREACHABLE = {
	DATABASE_HOST: "127.0.0.1",
	DATABASE_PORT: "1",
	DATABASE_USER: "materialize",
	DATABASE_PASSWORD: "",
	DATABASE_NAME: "materialize",
};

await test(
	"the log says when the connector starts and stops, and why a call failed, which its caller's trace shows too",
	{ timeout: 10_000 },
	async () => {
		const { client, port, stop } = await start(UNREACHABLE);
		const params = [{ kind: { case: "stringValue" as const, value: PARAM } }];
		const headers = { traceparent: `00-${TRACE}-00f067aa0ba902b7-01` };
		const answers = client.query({ sql: SQL, params }, { headers });
		await assert.rejects(
			async () => {
				for await (const { rows } of answers) {
					assert.fail(`Got ${rows.length} rows`);
				}
			},
			{ code: Code.Unavailable },
		);
		const { lines, traces } = await stop();

		const entries = lines.map((line): unknown => JSON.parse(line));
		assert.partialDeepStrictEqual(entries, [
			{ level: "info", msg: "Listening", port },
			{ level: "error", msg: "A call failed", sql: SQL, trace_id: TRACE },
			{ level: "info", msg: "Stopping" },
		]);
		// The reason is the driver's own, and what the caller sent as a parameter stays out
		assert.match(lines[1], /ECONNREFUSED/);
		assert(!lines.join().includes(PARAM));
		assert.match(traces, new RegExp(TRACE));
		assert.match(traces, /hello-connector/);
		assert.match(traces, /The database is unavailable/);
		assert(!traces.includes(PARAM));
	},
);

await test(
	"a subscription's trace stops at its first rows, and doesn't wait for it to end",
	options,
	async () => {
		const { client, stop } = await start({});
		const request = { sql: "select id from mz_tables", key: ["id"] };
		const messages = client.subscribe(request)[Symbol.asyncIterator]();
		await messages.next();
		const received = Date.now();
		await setTimeout(100);
		const cutOff = assert.rejects(messages.next());
		const { traces } = await stop();
		await cutOff;

		const [, nanoseconds] = /"endTimeUnixNano":"(\d+)"/.exec(traces) ?? [];
		const ended = Number(nanoseconds) / 1_000_000;
		assert(ended < received + 100, `It ended at ${ended}, not ${received}`);
	},
);

await test("a setting that's missing or wrong stops the connector, and says which", async () => {
	for (const [settings, reason] of [
		[{ DATABASE_HOST: undefined }, /DATABASE_HOST isn't set/],
		[{ DATABASE_PORT: "6875x" }, /DATABASE_PORT must be a whole number/],
	] as const) {
		const connector = await run({ ...UNREACHABLE, ...settings });
		const [errors] = await Promise.all([
			text(connector.stderr),
			once(connector, "close"),
		]);
		assert.equal(connector.exitCode, 1);
		assert.match(errors, reason);
	}
});

type Settings = Record<string, string | undefined>;

// Starts a connector on a database, which is the tests' own unless the settings name another, and somewhere for it to
// send its traces
async function start(database: Settings) {
	const traces: string[] = [];
	const collector = createServer((request, response) => {
		void text(request).then((sent) => {
			traces.push(sent);
			response.end();
		});
	});
	const collectorPort = await getPort();
	collector.listen(collectorPort);
	const port = await getPort();
	const connector = await run({
		CONNECTOR_PORT: String(port),
		OTEL_SERVICE_NAME: "hello-connector",
		OTEL_EXPORTER_OTLP_ENDPOINT: `http://localhost:${String(collectorPort)}`,
		...database,
	});
	const lines: string[] = [];
	const output = createInterface(connector.stdout);
	output.on("line", (line) => lines.push(line));
	await once(output, "line");
	const transport = createGrpcTransport({
		baseUrl: `http://localhost:${String(port)}`,
	});
	return {
		client: createClient(ConnectorService, transport),
		port,
		// Gives what it logged, and the traces it sent
		stop: async () => {
			connector.kill("SIGTERM");
			await once(connector, "close");
			collector.close();
			assert.equal(connector.exitCode, 0);
			return { lines, traces: traces.join() };
		},
	};
}

// Runs a connector with these settings, and defaults for the rest
async function run(settings: Settings) {
	return spawn("node", ["src/main.ts"], {
		env: {
			...process.env,
			CONNECTOR_PORT: String(await getPort()),
			METRICS_PORT: String(await getPort()),
			DATABASE_MAX_QUERIES: "1",
			DATABASE_MAX_SUBSCRIPTIONS: "1",
			DATABASE_CONNECTION_TIMEOUT_MS: "1000",
			...settings,
		},
		timeout: LONGEST_RUN_MS,
	});
}
