// Reads the hello example's greetings each way it offers, as a client of an installed app does, and changes them to run
// its trigger. It uses the cluster that kubectl does.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { describe, test, type TestContext } from "node:test";

const GREETING = { id: 1, message: "hello world", language: "en" };

// Finds the worker's pods
const WORKER =
	"--selector=app.kubernetes.io/instance=hello,app.kubernetes.io/component=worker";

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

// Calls the app's function with these arguments
async function callFunction(t: TestContext, args: object): Promise<Response> {
	const restate = await forward(t, "restate", "restate", 8080);
	return fetch(`${restate}/hello/readGreetings`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(args),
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

// The name of the worker's pod, once there is one
function waitForWorker(): string {
	return runKubectl(
		"wait",
		"pod",
		"--namespace=default",
		WORKER,
		"--for=create",
		"--timeout=10s",
		"--output=jsonpath={.metadata.name}",
	);
}

// Checks that a worker's pod has finished a run of the trigger, and gives all its metrics
function checkTriggerRan(pod: string): string {
	const metrics = runKubectl(
		"get",
		"--raw",
		`/api/v1/namespaces/default/pods/${pod}:9464/proxy/metrics`,
	);
	assert.match(
		metrics,
		/^colada_worker_trigger_duration_milliseconds_count\{trigger="logGreetings".*\} [1-9]/m,
	);
	return metrics;
}

await describe("the installed app", { timeout: 30_000 }, async () => {
	await test("answers a query", async (t) => {
		const answer = await ask(
			t,
			"{ greetings { id message language } }",
			"application/json",
		);
		assert.deepEqual(await answer.json(), { data: { greetings: [GREETING] } });
	});

	await test("answers a subscription", async (t) => {
		const answer = await ask(
			t,
			"subscription { greetings { operation key data { id message language } } }",
			"text/event-stream",
		);
		const data = {
			greetings: [{ operation: "INSERT", key: 1, data: GREETING }],
		};
		assert.deepEqual(await firstMessage(answer), { data });
	});

	await test("runs a function", async (t) => {
		const english = await callFunction(t, { language: "en" });
		assert.deepEqual(await english.json(), [GREETING]);
		const french = await callFunction(t, { language: "fr" });
		assert.deepEqual(await french.json(), []);
	});

	await test("refuses a function's arguments that don't fit", async (t) => {
		const response = await callFunction(t, { language: "de" });
		assert.equal(response.status, 400);
		assert.match(await response.text(), /language/);
	});

	await test("runs a trigger", async (t) => {
		const pod = waitForWorker();
		// The worker may not have subscribed to the greetings yet, so this changes them until it has
		await t.waitFor(
			() => {
				runSql(
					"INSERT INTO greetings VALUES (2, 'hi', 'en')",
					"DELETE FROM greetings WHERE id = 2",
				);
				checkTriggerRan(pod);
			},
			{ interval: 500, timeout: 10_000 },
		);
	});

	await test("carries on with a trigger after its worker was down", async (t) => {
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
				WORKER,
				"--for=delete",
				"--timeout=10s",
			);
			runSql("INSERT INTO greetings VALUES (2, 'hi', 'en')");
		} finally {
			runKubectl(
				"scale",
				"restatedeployment/hello",
				"--namespace=default",
				"--replicas=1",
			);
		}
		// Waiting for a pod to be ready fails if there isn't one yet
		const pod = waitForWorker();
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
				assert.match(
					checkTriggerRan(pod),
					/^colada_worker_trigger_delay_milliseconds\{trigger="logGreetings".*\} 0$/m,
				);
			},
			{ interval: 500, timeout: 10_000 },
		);
	});
});
