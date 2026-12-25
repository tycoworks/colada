// Starts a connector for a test, and reads what it sends
import { toJson } from "@bufbuild/protobuf";
import { ListValueSchema, type ListValue } from "@bufbuild/protobuf/wkt";
import { createClient } from "@connectrpc/connect";
import { createGrpcTransport } from "@connectrpc/connect-node";
import { ConnectorService } from "@tycoworks/colada-protocol";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:net";
import { serve } from "../src/api/server.ts";
import type { Database } from "../src/database/types.ts";

// A connector on a port of its own, with a client to call it
export async function start(database: Database) {
	const port = await freePort();
	const stop = await serve(port, database);
	const transport = createGrpcTransport({
		baseUrl: `http://localhost:${String(port)}`,
	});
	return { stop, client: createClient(ConnectorService, transport) };
}

async function freePort() {
	const server = createServer().listen(0);
	await once(server, "listening");
	const address = server.address();
	server.close();
	await once(server, "close");
	assert(address !== null && typeof address === "object");
	return address.port;
}

// A row's values, out of the messages that carry them
export function valuesOf(row: ListValue | undefined) {
	assert(row);
	return toJson(ListValueSchema, row);
}
