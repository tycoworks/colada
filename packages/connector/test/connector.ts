// Starts a connector for a test, and reads what it sends
import { createClient } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import { ConnectorService, type Update } from "@tycoworks/colada-protocol";
import {
	Health,
	HealthCheckResponse_ServingStatus as ServingStatus,
} from "@tycoworks/colada-protocol/health";
import getPort from "get-port";
import assert from "node:assert/strict";
import { serve } from "../src/api/server.ts";
import type { Database } from "../src/database/types.ts";

// A connector on a port of its own, with a client to call it
export async function start(database: Database) {
	const port = await getPort();
	const stop = await serve(port, database);
	const url = `http://localhost:${String(port)}`;
	const transport = createGrpcTransport({ baseUrl: url });
	const health = createClient(Health, transport);
	// Asks as Kubernetes does
	async function isServing(service: string) {
		const { status } = await health.check({ service });
		return status === ServingStatus.SERVING;
	}
	return {
		url,
		stop,
		client: createClient(ConnectorService, transport),
		isReady: () => isServing(""),
		isAlive: () => isServing("liveness"),
	};
}

// A row's values, out of the JSON that carries them
export function valuesOf(row: string): unknown[] {
	const values: unknown = JSON.parse(row);
	assert(Array.isArray(values));
	return values;
}

// The same for a row that changed, as it is now and as it was
export function updateOf({ row, oldRow }: Update) {
	return { row: valuesOf(row), oldRow: valuesOf(oldRow) };
}
