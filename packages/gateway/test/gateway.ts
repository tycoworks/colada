// Runs the gateway as its container does, and sends it GraphQL
import getPort from "get-port";
import { createClient } from "graphql-sse";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

// Starts a gateway on a schema.yaml and a connector
export async function startGateway(schema: string, connectorUrl: string) {
	const directory = mkdtempSync(join(tmpdir(), "gateway-"));
	const path = join(directory, "schema.yaml");
	writeFileSync(path, schema);
	const port = await getPort();
	const gateway = await startService("src/main.ts", {
		GATEWAY_PORT: String(port),
		CONNECTOR_URL: connectorUrl,
		SCHEMA_PATH: path,
	});
	const url = `http://localhost:${String(port)}/graphql`;
	const client = createClient({ url, retryAttempts: 0 });
	return {
		log: gateway.log,
		schemaPath: path,
		query: (query: string, options?: QueryOptions) => ask(url, query, options),
		subscribe: (query: string) => client.iterate({ query }),
		stop: async () => {
			rmSync(directory, { recursive: true });
			return gateway.stop();
		},
	};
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

export interface QueryOptions {
	variables?: Record<string, unknown>;
	signal?: AbortSignal;
}

async function ask(
	url: string,
	query: string,
	{ variables = {}, signal }: QueryOptions = {},
): Promise<unknown> {
	const response = await fetch(url, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ query, variables }),
		signal: signal ?? null,
	});
	return response.json();
}
