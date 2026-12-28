// Runs the connector as its container does, with a database that can't be reached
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

const SQL = "select $1::text";
const PARAM = "private";
const TRACE = "4bf92f3577b34da6a3ce929d0e0e4736";

await test(
	"the log says when the connector starts and stops, and why a call failed, which its caller's trace shows too",
	{ timeout: 10_000 },
	async () => {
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
		const connector = spawn("node", ["src/main.ts"], {
			env: {
				...process.env,
				CONNECTOR_PORT: String(port),
				METRICS_PORT: String(await getPort()),
				DATABASE_HOST: "127.0.0.1",
				DATABASE_PORT: "1",
				DATABASE_USER: "materialize",
				DATABASE_PASSWORD: "",
				DATABASE_NAME: "materialize",
				DATABASE_MAX_QUERIES: "1",
				DATABASE_MAX_SUBSCRIPTIONS: "1",
				DATABASE_CONNECTION_TIMEOUT_MS: "1000",
				OTEL_SERVICE_NAME: "hello-connector",
				OTEL_EXPORTER_OTLP_ENDPOINT: `http://localhost:${String(collectorPort)}`,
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
		connector.kill("SIGTERM");
		await once(connector, "close");
		collector.close();

		assert.equal(connector.exitCode, 0);
		const entries = lines.map((line): unknown => JSON.parse(line));
		assert.partialDeepStrictEqual(entries, [
			{ level: "info", msg: "Listening", port },
			{ level: "error", msg: "A call failed", sql: SQL, trace_id: TRACE },
			{ level: "info", msg: "Stopping" },
		]);
		// The reason is the driver's own, and what the caller sent as a parameter stays out
		assert.match(lines[1], /ECONNREFUSED/);
		assert(!lines.join().includes(PARAM));
		assert.match(traces.join(), new RegExp(TRACE));
		assert.match(traces.join(), /hello-connector/);
		assert.match(traces.join(), /The database is unavailable/);
		assert(!traces.join().includes(PARAM));
	},
);
