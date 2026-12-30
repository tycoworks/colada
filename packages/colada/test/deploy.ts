// Reads the hello example's greetings each way it offers, as a client of an installed app does, and changes them to run
// its trigger. It uses the cluster that kubectl does.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { describe, test, type TestContext } from "node:test";

const GREETING = { id: 1, message: "hello world" };

// Forwards any free port of this machine to a service until the test ends, and gives its address, once kubectl has
// said what it is, such as "Forwarding from 127.0.0.1:50123 -> 4000"
async function forward(
	t: TestContext,
	namespace: string,
	service: string,
	port: number,
): Promise<string> {
	const kubectl = spawn(
		"kubectl",
		[
			"port-forward",
			`--namespace=${namespace}`,
			`service/${service}`,
			`:${port}`,
		],
		{ stdio: ["ignore", "pipe", "inherit"] },
	);
	t.after(() => kubectl.kill());
	const output: unknown[] = await once(createInterface(kubectl.stdout), "line");
	const address = /127\.0\.0\.1:\d+/.exec(output.join());
	assert.ok(address, `kubectl said ${output.join()}`);
	return `http://${address[0]}`;
}

// Sends the gateway a request, for an answer in the format named
async function ask(
	t: TestContext,
	query: string,
	accept: string,
): Promise<Response> {
	const gateway = await forward(t, "default", "hello-gateway", 4000);
	return fetch(`${gateway}/graphql`, {
		method: "POST",
		headers: { accept, "content-type": "application/json" },
		body: JSON.stringify({ query }),
	});
}

// The first message of a subscription, which goes on until its client leaves
async function firstMessage({ body }: Response): Promise<unknown> {
	assert.ok(body);
	let text = "";
	for await (const part of body.pipeThrough(new TextDecoderStream())) {
		text += part;
		const message = /^event: next\ndata: (.*)\n\n/m.exec(text);
		if (message) {
			return JSON.parse(message[1]);
		}
	}
	assert.fail(`The subscription ended after ${text}`);
}

// Runs each statement on the app's database, in a transaction of its own
function runSql(...statements: string[]): void {
	execFileSync("kubectl", [
		"exec",
		"--namespace=default",
		"deployment/materialize",
		"--",
		"psql",
		"--host=localhost",
		"--port=6875",
		"--username=materialize",
		...statements.map((statement) => `--command=${statement}`),
	]);
}

// Runs kubectl, and gives what it says
function runKubectl(...args: string[]): string {
	return execFileSync("kubectl", args, { encoding: "utf8" });
}

await describe("the installed app", { timeout: 30_000 }, async () => {
	await test("answers a query", async (t) => {
		const answer = await ask(
			t,
			"{ greetings { id message } }",
			"application/json",
		);
		assert.deepEqual(await answer.json(), { data: { greetings: [GREETING] } });
	});

	await test("answers a subscription", async (t) => {
		const answer = await ask(
			t,
			"subscription { greetings { operation key data { id message } } }",
			"text/event-stream",
		);
		const data = {
			greetings: [{ operation: "INSERT", key: 1, data: GREETING }],
		};
		assert.deepEqual(await firstMessage(answer), { data });
	});

	await test("runs a mutation", async (t) => {
		const restate = await forward(t, "restate", "restate", 8080);
		const response = await fetch(`${restate}/hello/readGreetings`, {
			method: "POST",
		});
		assert.deepEqual(await response.json(), [GREETING]);
	});

	await test("runs a trigger", async (t) => {
		const restate = await forward(t, "restate", "restate", 9070);
		const query =
			"SELECT count(*) > 1 AS ran FROM sys_invocation WHERE target_service_key = 'logGreetings' AND target_handler_name = 'runBatch' AND completion_result = 'success'";
		// The first call only saves the time that the trigger starts from. The worker may not have subscribed to the
		// greetings yet, so this changes them until there's another.
		await t.waitFor(
			async () => {
				runSql(
					"INSERT INTO greetings VALUES (2, 'hi')",
					"DELETE FROM greetings WHERE id = 2",
				);
				const response = await fetch(`${restate}/query`, {
					method: "POST",
					headers: {
						accept: "application/json",
						"content-type": "application/json",
					},
					body: JSON.stringify({ query }),
				});
				assert.partialDeepStrictEqual(await response.json(), {
					rows: [{ ran: true }],
				});
			},
			{ interval: 500, timeout: 10_000 },
		);
	});

	await test("carries on with a trigger after its worker was down", async (t) => {
		const worker =
			"--selector=app.kubernetes.io/instance=hello,app.kubernetes.io/component=worker";
		t.after(() => {
			runSql("DELETE FROM greetings WHERE id = 2");
		});
		// The greeting comes once the old worker has gone, and before there's a new one. A trigger that lost its saved time
		// would start from now, and never hear of it.
		try {
			runKubectl(
				"scale",
				"restatedeployment/hello",
				"--namespace=default",
				"--replicas=0",
			);
			runKubectl(
				"wait",
				"pod",
				"--namespace=default",
				worker,
				"--for=delete",
				"--timeout=10s",
			);
			runSql("INSERT INTO greetings VALUES (2, 'hi')");
		} finally {
			runKubectl(
				"scale",
				"restatedeployment/hello",
				"--namespace=default",
				"--replicas=1",
			);
		}
		// Waiting for a pod to be ready fails if there isn't one yet
		const pod = runKubectl(
			"wait",
			"pod",
			"--namespace=default",
			worker,
			"--for=create",
			"--timeout=10s",
			"--output=jsonpath={.metadata.name}",
		);
		runKubectl(
			"wait",
			`pod/${pod}`,
			"--namespace=default",
			"--for=condition=Ready",
			"--timeout=10s",
		);
		// The new pod counts from 0, so any run is one of its own
		await t.waitFor(
			() => {
				const metrics = runKubectl(
					"get",
					"--raw",
					`/api/v1/namespaces/default/pods/${pod}:9464/proxy/metrics`,
				);
				assert.match(
					metrics,
					/^colada_worker_trigger_duration_milliseconds_count\{trigger="logGreetings".*\} [1-9]/m,
				);
				assert.match(
					metrics,
					/^colada_worker_trigger_delay_milliseconds\{trigger="logGreetings".*\} 0$/m,
				);
			},
			{ interval: 500, timeout: 10_000 },
		);
	});
});
