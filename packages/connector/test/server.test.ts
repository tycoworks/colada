import { Code, createClient } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import { ConnectorService } from "@tycoworks/colada-protocol";
import assert from "node:assert/strict";
import { test } from "node:test";
import { serve } from "../src/server.ts";

const port = 50051;

const server = await serve(port);

const client = createClient(
	ConnectorService,
	createGrpcTransport({ baseUrl: `http://localhost:${String(port)}` }),
);

await test("the connector answers a query as unimplemented", async () => {
	const responses = client.query({ source: "positions" });
	await assert.rejects(responses[Symbol.asyncIterator]().next(), {
		code: Code.Unimplemented,
	});
});

await test("the connector answers a subscription as unimplemented", async () => {
	const responses = client.subscribe({ source: "positions" });
	await assert.rejects(responses[Symbol.asyncIterator]().next(), {
		code: Code.Unimplemented,
	});
});

server.close();
