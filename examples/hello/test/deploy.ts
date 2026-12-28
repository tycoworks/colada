// Asks the hello example for its greetings, as a client of an installed app does. It uses the cluster that kubectl does.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { after, before, describe, test } from "node:test";

const GREETING = { id: 1, message: "hello world" };

// The gateway, on any free port of this machine
const forward = spawn(
	"kubectl",
	["port-forward", "service/hello-gateway", ":4000"],
	{ stdio: ["ignore", "pipe", "inherit"] },
);
let url: string;

// Waits for kubectl to say where the gateway is, such as "Forwarding from 127.0.0.1:50123 -> 4000"
async function start() {
	const output: unknown[] = await once(createInterface(forward.stdout), "line");
	const address = /127\.0\.0\.1:\d+/.exec(output.join());
	assert.ok(address, `kubectl said ${output.join()}`);
	url = `http://${address[0]}/graphql`;
}

// Sends a request, and gives the whole answer in the format named
async function ask(query: string, accept: string): Promise<string> {
	const response = await fetch(url, {
		method: "POST",
		headers: { accept, "content-type": "application/json" },
		body: JSON.stringify({ query }),
	});
	return response.text();
}

await describe("the installed app", { timeout: 30_000 }, async () => {
	before(start);
	after(() => forward.kill());

	await test("answers a query", async () => {
		const answer = await ask(
			"{ greetings { id message } }",
			"application/json",
		);
		assert.deepEqual(JSON.parse(answer), { data: { greetings: [GREETING] } });
	});

	await test("answers a subscription", async () => {
		// The view's rows can never change, so the subscription ends after its first message
		const messages = await ask(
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
});
