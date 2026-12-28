// Builds an app's worker with the colada command, runs it behind a Restate server on this machine, and calls its
// mutation through Restate
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { parse } from "yaml";

const BUILD = "build";
// Restate's addresses for clients and its admin API, its port for its own nodes, and the worker's two ports,
// each clear of a Restate on its usual ports
const INGRESS = "127.0.0.1:18080";
const ADMIN = "127.0.0.1:19070";
const NODE_PORT = "15122";
const WORKER_PORT = "19080";
const HEALTH_PORT = "18081";
// How many times the test tries to register the worker while Restate and the worker start, and how far
// apart
const ATTEMPTS = 80;
const ATTEMPT_MS = 250;

execFileSync("node_modules/.bin/colada", [
	"build",
	"test/app.ts",
	BUILD,
	"--name",
	"hello",
]);

await test("an app with only a mutation gets a worker, and no connector or gateway", () => {
	const values: unknown = parse(
		readFileSync(join(BUILD, "values.yaml"), "utf8"),
	);
	assert.deepEqual(values, { worker: { enabled: true, port: 9080 } });
});

await test("the chart gives the worker its ports, and checks that it's ready and alive", () => {
	const yaml = execFileSync("helm", [
		"template",
		"hello",
		"chart",
		"--set=image=worker:1,port=9080,restate.cluster=restate",
	]);
	const manifest: unknown = parse(yaml.toString());
	const container = {
		ports: [
			{ name: "restate", containerPort: 9080 },
			{ name: "health", containerPort: 8081 },
		],
		readinessProbe: { tcpSocket: { port: "restate" } },
		livenessProbe: { httpGet: { path: "/", port: "health" } },
		env: [
			{ name: "PORT", value: "9080" },
			{ name: "HEALTH_PORT", value: "8081" },
		],
	};
	assert.partialDeepStrictEqual(manifest, {
		kind: "RestateDeployment",
		spec: { template: { spec: { containers: [container] } } },
	});
});

await test(
	"a worker runs its app's mutation, and says that it's alive",
	{ timeout: 30_000 },
	async (t) => {
		const data = mkdtempSync(join(tmpdir(), "restate-"));
		const restate = spawn(
			"node_modules/.bin/restate-server",
			[
				"--base-dir",
				data,
				"--listen-mode",
				"tcp",
				"--bind-port",
				NODE_PORT,
				"--no-logo",
			],
			{
				env: {
					...process.env,
					RESTATE_INGRESS__BIND_ADDRESS: INGRESS,
					RESTATE_ADMIN__BIND_ADDRESS: ADMIN,
				},
			},
		);
		const worker = spawn("node", [join(BUILD, "main.mjs")], {
			env: { ...process.env, PORT: WORKER_PORT, HEALTH_PORT },
		});
		const entries: unknown[] = [];
		createInterface(worker.stdout).on("line", (line) =>
			entries.push(JSON.parse(line)),
		);
		t.after(() => {
			worker.kill();
			restate.kill();
			rmSync(data, { recursive: true, force: true });
		});

		await register(`http://127.0.0.1:${WORKER_PORT}`);
		const response = await fetch(`http://${INGRESS}/hello/hello`, {
			method: "POST",
		});
		assert.equal(await response.json(), "hello world");
		// Asks as Kubernetes does
		assert.ok((await fetch(`http://127.0.0.1:${HEALTH_PORT}`)).ok);
		// Restate's SDK logs that it's listening, and it goes to the worker's log as JSON
		assert.partialDeepStrictEqual(entries, [
			{ msg: `Restate SDK started listening on ${WORKER_PORT}...` },
		]);
	},
);

// Tells Restate where the worker is, trying again until both have started
async function register(uri: string): Promise<void> {
	for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
		const response = await fetch(`http://${ADMIN}/deployments`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ uri }),
		}).catch(() => undefined);
		if (response?.ok) {
			return;
		}
		await setTimeout(ATTEMPT_MS);
	}
	assert.fail("Restate never registered the worker");
}
