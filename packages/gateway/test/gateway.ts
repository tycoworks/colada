// Runs the gateway as its container does, and sends it GraphQL
import getPort from "get-port";
import { createClient } from "graphql-sse";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

// How long to wait before asking again whether a service is up
const POLL_MS = 50;

// Starts a gateway on a schema.yaml and a connector
export async function startGateway(
	schema: string,
	connectorUrl: string,
	{ ui = false } = {},
) {
	const directory = mkdtempSync(join(tmpdir(), "gateway-"));
	const path = join(directory, "schema.yaml");
	writeFileSync(path, schema);
	const port = await getPort();
	const metricsPort = await getPort();
	const origin = `http://localhost:${String(port)}`;
	const url = `${origin}/graphql`;
	// These two ask as Kubernetes does
	const isReady = async () => (await fetch(`${origin}/ready`)).ok;
	const isAlive = async () => (await fetch(`${origin}/healthcheck`)).ok;
	const settings = {
		PORT: String(port),
		METRICS_PORT: String(metricsPort),
		CONNECTOR_URL: connectorUrl,
		SCHEMA_PATH: path,
		UI: String(ui),
	};
	const gateway = await startService("src/main.ts", settings, isAlive);
	const client = createClient({ url, retryAttempts: 0 });
	return {
		url,
		isReady,
		isAlive,
		metrics: () => readMetrics(metricsPort),
		query: (query: string, options?: QueryOptions) => ask(url, query, options),
		subscribe: (query: string, variables: Variables = {}) =>
			client.iterate({ query, variables }),
		stop: async () => {
			rmSync(directory, { recursive: true });
			return gateway.stop();
		},
	};
}

// Starts a service with only these settings, and waits until it's up
export async function startService(
	main: string,
	settings: Record<string, string>,
	isUp: () => Promise<boolean>,
) {
	const { PATH } = process.env;
	const service = spawn("node", [main], {
		env: { PATH, ...settings },
		stdio: ["ignore", "ignore", "inherit"],
	});
	// Nothing answers until it's listening
	while (!(await isUp().catch(() => false))) {
		assert.equal(service.exitCode, null, `${main} stopped as it started`);
		await setTimeout(POLL_MS);
	}
	return {
		// Stops it as Kubernetes does, and returns its exit code
		stop: async () => {
			service.kill("SIGTERM");
			await once(service, "close");
			return service.exitCode;
		},
	};
}

// The metrics a service serves, as Prometheus reads them
export async function readMetrics(port: number): Promise<string> {
	const response = await fetch(`http://localhost:${String(port)}/metrics`);
	return response.text();
}

type Variables = Record<string, unknown>;

export interface QueryOptions {
	variables?: Variables;
	signal?: AbortSignal;
	headers?: Record<string, string>;
}

async function ask(
	url: string,
	query: string,
	{ variables = {}, signal, headers = {} }: QueryOptions = {},
): Promise<unknown> {
	const response = await fetch(url, {
		method: "POST",
		headers: { "content-type": "application/json", ...headers },
		body: JSON.stringify({ query, variables }),
		signal: signal ?? null,
	});
	return response.json();
}
