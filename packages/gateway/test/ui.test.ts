// Runs the gateway with no connector, since its UI is only a page
import assert from "node:assert/strict";
import { test } from "node:test";
import { startGateway } from "./gateway.ts";

const SCHEMA = `
sources:
  positions:
    primary_key: id
    columns: { id: int4 }

api:
  positions:
    source: positions
    serve: [query]
`;
const options = { timeout: 10_000 };

await test(
	"a gateway serves its UI only when it's asked to",
	options,
	async (t) => {
		for (const ui of [true, false]) {
			const url = "http://localhost:1";
			const gateway = await startGateway(SCHEMA, url, { ui });
			t.after(gateway.stop);
			const page = await fetch(gateway.url, {
				headers: { accept: "text/html" },
			});
			assert.equal((await page.text()).includes("GraphiQL"), ui);
		}
	},
);
