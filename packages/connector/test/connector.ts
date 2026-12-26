// Starts a connector for a test, and reads what it sends
import { createClient } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import { ConnectorService } from "@tycoworks/colada-protocol";
import { readSchema, readViews } from "@tycoworks/colada-common";
import getPort from "get-port";
import assert from "node:assert/strict";
import { serve } from "../src/api/server.ts";
import type { Database } from "../src/database/types.ts";

export const SCHEMA_PATH = "test/schema.yaml";

const views = readViews(readSchema(SCHEMA_PATH));

// A connector on a port of its own, with a client to call it
export async function start(database: Database) {
	const port = await getPort();
	const stop = await serve(port, views, database);
	const transport = createGrpcTransport({
		baseUrl: `http://localhost:${String(port)}`,
	});
	return { stop, client: createClient(ConnectorService, transport) };
}

// A row's values, out of the JSON that carries them
export function valuesOf(row: string): unknown[] {
	const values: unknown = JSON.parse(row);
	assert(Array.isArray(values));
	return values;
}
