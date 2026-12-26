// Runs the gateway with a connector that never answers, so no database is needed
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { ConnectorService } from "@tycoworks/colada-protocol";
import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { createServer } from "node:http2";
import { test } from "node:test";
import { freePort, startGateway } from "./gateway.ts";

const SCHEMA = `
sources:
  positions:
    primary_key: id
    columns: { id: int4 }

api:
  positions:
    source: positions
    serve: [query]
`;

await test(
	"a client that leaves ends its call to the connector, and the gateway stops when it's told to",
	{ timeout: 10_000 },
	async () => {
		const calls = new EventEmitter();
		const connector = createServer(
			connectNodeAdapter({
				routes: (router) =>
					router.service(ConnectorService, {
						async *query(_request, { signal }) {
							calls.emit("started");
							await once(signal, "abort");
							calls.emit("ended");
							yield {};
						},
					}),
			}),
		);
		const port = await freePort();
		connector.listen(port);
		const gateway = await startGateway(
			SCHEMA,
			`http://localhost:${String(port)}`,
		);

		const client = new AbortController();
		const started = once(calls, "started");
		const ended = once(calls, "ended");
		const answer = gateway.query("{ positions { id } }", client.signal);
		await started;
		client.abort();
		await assert.rejects(answer, { name: "AbortError" });
		await ended;

		assert.equal(await gateway.stop(), 0);
		connector.close();
		assert.partialDeepStrictEqual(gateway.log, [
			{ msg: "Listening" },
			{ msg: "Stopping" },
		]);
	},
);
