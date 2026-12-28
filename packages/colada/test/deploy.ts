// Reads the hello example's greetings each way it offers, as a client of an installed app does. It uses the cluster
// that kubectl does.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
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

// Sends the gateway a request, and gives the whole answer in the format named
async function ask(
	t: TestContext,
	query: string,
	accept: string,
): Promise<string> {
	const gateway = await forward(t, "default", "hello-gateway", 4000);
	const response = await fetch(`${gateway}/graphql`, {
		method: "POST",
		headers: { accept, "content-type": "application/json" },
		body: JSON.stringify({ query }),
	});
	return response.text();
}

await describe("the installed app", { timeout: 30_000 }, async () => {
	await test("answers a query", async (t) => {
		const answer = await ask(
			t,
			"{ greetings { id message } }",
			"application/json",
		);
		assert.deepEqual(JSON.parse(answer), { data: { greetings: [GREETING] } });
	});

	await test("answers a subscription", async (t) => {
		// The view's rows can never change, so the subscription ends after its first message
		const messages = await ask(
			t,
			"subscription { greetings { operation key data { id message } } }",
			"text/event-stream",
		);
		const data = {
			greetings: [{ operation: "INSERT", key: 1, data: GREETING }],
		};
		assert.ok(
			messages.includes(`event: next\ndata: ${JSON.stringify({ data })}\n`),
			messages,
		);
	});

	await test("runs a mutation", async (t) => {
		const restate = await forward(t, "restate", "restate", 8080);
		const response = await fetch(`${restate}/hello/readGreetings`, {
			method: "POST",
		});
		assert.deepEqual(await response.json(), [GREETING]);
	});
});
