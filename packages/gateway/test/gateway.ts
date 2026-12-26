// Runs the gateway as its container does, and sends it GraphQL
import { createClient } from "graphql-sse";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

// Starts a gateway on a schema.yaml and a connector
export async function startGateway(schema: string, connectorUrl: string) {
	const directory = mkdtempSync(join(tmpdir(), "gateway-"));
	const path = join(directory, "schema.yaml");
	writeFileSync(path, schema);
	const port = await freePort();
	const gateway = await startService("src/main.ts", {
		GATEWAY_PORT: String(port),
		CONNECTOR_URL: connectorUrl,
		SCHEMA_PATH: path,
	});
	const url = `http://localhost:${String(port)}/graphql`;
	const client = createClient({ url, retryAttempts: 0 });
	return {
		log: gateway.log,
		query: (query: string, signal?: AbortSignal) => ask(url, query, signal),
		subscribe: (query: string) => client.iterate({ query }),
		stop: async () => {
			rmSync(directory, { recursive: true });
			return gateway.stop();
		},
	};
}

// The messages of a subscription that ends by itself
export async function allOf(messages: AsyncIterable<unknown>) {
	const all = [];
	for await (const message of messages) {
		all.push(message);
	}
	return all;
}

// Starts a service with only these settings, and waits until it's listening
export async function startService(
	main: string,
	settings: Record<string, string>,
) {
	const { PATH } = process.env;
	const service = spawn("node", [main], {
		env: { PATH, ...settings },
		stdio: ["ignore", "pipe", "inherit"],
	});
	const log: unknown[] = [];
	const output = createInterface(service.stdout);
	output.on("line", (line) => log.push(JSON.parse(line)));
	await once(output, "line");
	return {
		log,
		// Stops it as Kubernetes does, and returns its exit code
		stop: async () => {
			service.kill("SIGTERM");
			await once(service, "close");
			return service.exitCode;
		},
	};
}

export async function freePort() {
	const server = createServer().listen(0);
	await once(server, "listening");
	const address = server.address();
	server.close();
	await once(server, "close");
	assert(address !== null && typeof address === "object");
	return address.port;
}

async function ask(
	url: string,
	query: string,
	signal?: AbortSignal,
): Promise<unknown> {
	const response = await fetch(url, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ query }),
		signal: signal ?? null,
	});
	return response.json();
}
