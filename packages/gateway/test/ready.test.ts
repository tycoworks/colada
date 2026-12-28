// Runs the gateway with a stand-in for the connector that only says whether it's ready
import { connectNodeAdapter } from "@connectrpc/connect-node";
import {
	Health,
	HealthCheckResponse_ServingStatus as ServingStatus,
} from "@tycoworks/colada-protocol/health";
import getPort from "get-port";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http2";
import { test } from "node:test";
import { startGateway } from "./gateway.ts";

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
const options = { timeout: 10_000 };

await test(
	"a gateway is ready only while its connector is, and alive without it",
	options,
	async (t) => {
		let status: ServingStatus = ServingStatus.NOT_SERVING;
		const connector = createServer(
			connectNodeAdapter({
				routes: (router) =>
					router.service(Health, { check: () => ({ status }) }),
			}),
		);
		const port = await getPort();
		const url = `http://localhost:${String(port)}`;
		const gateway = await startGateway(SCHEMA, url);
		t.after(async () => {
			await gateway.stop();
			connector.close();
		});
		// Nothing is there yet
		assert.equal(await gateway.isReady(), false);
		assert.equal(await gateway.isAlive(), true);
		connector.listen(port);
		await once(connector, "listening");
		assert.equal(await gateway.isReady(), false);
		status = ServingStatus.SERVING;
		assert.equal(await gateway.isReady(), true);
		status = ServingStatus.NOT_SERVING;
		assert.equal(await gateway.isReady(), false);
	},
);
