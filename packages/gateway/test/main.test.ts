// Runs the gateway with a stand-in for the connector, so no database is needed
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { ConnectorService } from "@tycoworks/colada-protocol";
import getPort from "get-port";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { createServer } from "node:http2";
import { after, before, describe, test } from "node:test";
import { startGateway } from "./gateway.ts";

const SCHEMA = `
sources:
  positions:
    primary_key: id
    columns: { id: int4 }
  unlucky:
    primary_key: id
    columns: { id: int4 }

api:
  positions:
    source: positions
    serve: [query, subscription]
  unlucky:
    source: unlucky
    serve: [subscription]
`;
const options = { timeout: 10_000 };

// The stand-in never answers a query. A subscription has one row, which never changes, and an unlucky one
// then loses its database.
const calls = new EventEmitter();
const connector = createServer(
	connectNodeAdapter({
		routes: (router) =>
			router.service(ConnectorService, {
				async *query(_request, { signal, requestHeader }) {
					calls.emit("started", requestHeader.get("traceparent"));
					await once(signal, "abort");
					calls.emit("ended");
					yield {};
				},
				async *subscribe({ sql }, { signal, requestHeader }) {
					calls.emit("started", requestHeader.get("traceparent"));
					yield { inserts: ["[1]"] };
					if (sql.includes("unlucky")) {
						throw new ConnectError("The database is gone", Code.Unavailable);
					}
					await once(signal, "abort");
					calls.emit("ended");
				},
			}),
	}),
);

let gateway: Awaited<ReturnType<typeof startGateway>>;

async function start() {
	const port = await getPort();
	connector.listen(port);
	gateway = await startGateway(SCHEMA, `http://localhost:${String(port)}`);
}

await describe("a gateway", options, async () => {
	before(start);
	after(() => connector.close());

	await test("ends a query when its client leaves", async () => {
		const client = new AbortController();
		const started = once(calls, "started");
		const ended = once(calls, "ended");
		const answer = gateway.query("{ positions { id } }", {
			signal: client.signal,
		});
		await started;
		client.abort();
		await assert.rejects(answer, { name: "AbortError" });
		await ended;
	});

	await test("ends a subscription when its client leaves, even when no row is changing", async () => {
		const ended = once(calls, "ended");
		const messages = gateway.subscribe("subscription { positions { key } }");
		assert.deepEqual((await messages.next()).value, {
			data: { positions: [{ key: 1 }] },
		});
		await messages.return?.();
		await ended;
	});

	await test("gives the connector the trace of each request", async () => {
		const trace = "4bf92f3577b34da6a3ce929d0e0e4736";
		for (const query of [
			"{ positions { id } }",
			"subscription { positions { key } }",
		]) {
			const client = new AbortController();
			const started = once(calls, "started");
			const ended = once(calls, "ended");
			const answer = gateway.query(query, {
				signal: client.signal,
				headers: {
					accept: "application/json, text/event-stream",
					traceparent: `00-${trace}-00f067aa0ba902b7-01`,
				},
			});
			assert.match(String(await started), new RegExp(trace));
			client.abort();
			await assert.rejects(answer, { name: "AbortError" });
			await ended;
		}
	});

	await test("ends a subscription that fails with an error", async () => {
		const messages = await Array.fromAsync(
			gateway.subscribe("subscription { unlucky { key } }"),
		);
		assert.partialDeepStrictEqual(messages, [
			{ data: { unlucky: [{ key: 1 }] } },
			{ errors: [{ message: "Unexpected error." }] },
		]);
	});

	await test("counts what's asked of each view, and not a client that leaves as a failure", async () => {
		const messages = gateway.subscribe("subscription { positions { key } }");
		await messages.next();
		await Array.fromAsync(
			gateway.subscribe("subscription { unlucky { key } }"),
		);
		const client = new AbortController();
		const started = once(calls, "started");
		const answer = gateway.query("{ positions { id } }", {
			signal: client.signal,
		});
		await started;
		const left = once(calls, "ended");
		client.abort();
		await assert.rejects(answer, { name: "AbortError" });
		await left;

		const metrics = await gateway.metrics();
		assert.match(metrics, /_subscription_open{view="positions".*} 1\n/);
		assert.match(metrics, /_subscription_open{view="unlucky".*} 0\n/);
		assert.match(metrics, /_changes_total{view="unlucky".*} [1-9]/);
		assert.match(
			metrics,
			/_start_duration_milliseconds_count{view="unlucky".*} [1-9]/,
		);
		assert.doesNotMatch(metrics, /_query_duration_milliseconds_count/);
		const failures = metrics.match(/^.*_failures_total{.*$/gm) ?? [];
		assert.equal(failures.length, 1);
		assert.match(failures[0], /{view="unlucky",.*reason="Unavailable"/);
		await messages.return?.();
	});

	await test("stops when it's told to, and ends the open subscriptions", async () => {
		const ended = once(calls, "ended");
		const messages = gateway.subscribe("subscription { positions { key } }");
		await messages.next();
		const cutOff = assert.rejects(messages.next());
		assert.equal(await gateway.stop(), 0);
		await Promise.all([cutOff, ended]);
	});
});
