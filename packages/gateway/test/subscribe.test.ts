// Subscriptions, through a gateway and a connector to Materialize
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { setTimeout } from "node:timers/promises";
import { z } from "zod";
import { options, startOnTables } from "./database.ts";

const TABLES = [
	"create table trades (id int, symbol text, quantity bigint)",
	"insert into trades values (1, 'AAPL', 100)",
	"create table quotes (id int, symbol text, price numeric)",
	"create table positions (id int, quantity int)",
	"insert into positions values (1, 10), (2, 20), (3, 30)",
];

const SCHEMA = `
sources:
  trades:
    primary_key: id
    columns:
      id: int4
      symbol: text
      quantity: int8
  quotes:
    primary_key: id
    columns:
      id: int4
      symbol: text
      price: numeric
  positions:
    primary_key: id
    columns:
      id: int4
      quantity: int4

api:
  trades:
    source: trades
    serve: [subscription]
  quotes:
    source: quotes
    serve: [subscription]
  positions:
    source: positions
    serve: [subscription]
`;

let gateway: Awaited<ReturnType<typeof startOnTables>>;

async function start() {
	gateway = await startOnTables(TABLES, SCHEMA);
}

// Subscribes, and gives a function that waits for the next message's updates
function subscribe(request: string) {
	const messages = gateway.subscribe(request);
	return {
		next: async () => {
			const message = await messages.next();
			return Message.parse(message.value).data;
		},
		leave: () => messages.return?.(),
	};
}

const Message = z.object({ data: z.unknown() });

// Waits until the connector's metrics are as they should be
async function untilConnector(areRight: (metrics: string) => boolean) {
	while (!areRight(await gateway.connectorMetrics())) {
		await setTimeout(50);
	}
}

function connectionsIn(metrics: string) {
	return Number(
		/_connection_count{.*"subscriptions".*} (.*)/.exec(metrics)?.[1],
	);
}

function delayIn(metrics: string) {
	return Number(/_delay_milliseconds{.*} (.*)/.exec(metrics)?.[1]);
}

await describe("a subscription", options, async () => {
	before(start);
	after(() => gateway.stop());

	await test("sends the rows, then each change, with changes made together in one message", async () => {
		const { next, leave } = subscribe(
			"subscription { trades { operation key data { id symbol quantity } } }",
		);
		const apple = { id: 1, symbol: "AAPL", quantity: 100 };
		const google = { id: 2, symbol: "GOOG", quantity: 5 };
		const microsoft = { id: 3, symbol: "MSFT", quantity: 50 };
		assert.deepEqual(await next(), {
			trades: [{ operation: "INSERT", key: 1, data: apple }],
		});

		await gateway.change(
			"insert into trades values (2, 'GOOG', 5), (3, 'MSFT', 50)",
		);
		const inserted = z.object({ trades: z.array(z.unknown()) });
		assert.deepEqual(
			new Set(inserted.parse(await next()).trades),
			new Set([
				{ operation: "INSERT", key: 2, data: google },
				{ operation: "INSERT", key: 3, data: microsoft },
			]),
		);

		await gateway.change("update trades set quantity = 60 where id = 3");
		assert.deepEqual(await next(), {
			trades: [
				{ operation: "UPDATE", key: 3, data: { ...microsoft, quantity: 60 } },
			],
		});

		await gateway.change("delete from trades where id = 1");
		assert.deepEqual(await next(), {
			trades: [{ operation: "DELETE", key: 1, data: null }],
		});
		await leave();
	});

	await test("sends an empty message when there are no rows, and nothing when only other columns change", async () => {
		const { next, leave } = subscribe(
			"subscription { quotes { operation key data { symbol } } }",
		);
		assert.deepEqual(await next(), { quotes: [] });

		await gateway.change("insert into quotes values (1, 'AAPL', 1.5)");
		const data = { symbol: "AAPL" };
		assert.deepEqual(await next(), {
			quotes: [{ operation: "INSERT", key: 1, data }],
		});

		await gateway.change("update quotes set price = 2.5");
		await gateway.change("delete from quotes");
		assert.deepEqual(await next(), {
			quotes: [{ operation: "DELETE", key: 1, data: null }],
		});
		await leave();
	});

	await test("sends a row that moves into the limit, and a delete for the one it replaces", async () => {
		const { next, leave } = subscribe(`subscription {
			positions(order_by: [{ quantity: desc }], limit: 1) { operation key data { quantity } }
		}`);
		assert.deepEqual(await next(), {
			positions: [{ operation: "INSERT", key: 3, data: { quantity: 30 } }],
		});

		await gateway.change("update positions set quantity = 40 where id = 1");
		assert.deepEqual(await next(), {
			positions: [
				{ operation: "INSERT", key: 1, data: { quantity: 40 } },
				{ operation: "DELETE", key: 3, data: null },
			],
		});
		await leave();
	});

	await test("sends an insert for a row that starts to match a filter, and a delete when it stops", async () => {
		const { next, leave } = subscribe(`subscription {
			positions(where: { quantity: { _gt: 100 } }) { operation key }
		}`);
		assert.deepEqual(await next(), { positions: [] });

		await gateway.change("update positions set quantity = 200 where id = 2");
		assert.deepEqual(await next(), {
			positions: [{ operation: "INSERT", key: 2 }],
		});

		await gateway.change("update positions set quantity = 20 where id = 2");
		assert.deepEqual(await next(), {
			positions: [{ operation: "DELETE", key: 2 }],
		});
		await leave();
	});

	await test("ends after its first message when its rows can never change", async () => {
		const messages = await Array.fromAsync(
			gateway.subscribe("subscription { positions(limit: 0) { key } }"),
		);
		assert.deepEqual(messages, [{ data: { positions: [] } }]);
	});

	await test("is in the connector's metrics while it's open, with how far behind it is", async () => {
		const { next, leave } = subscribe("subscription { quotes { key } }");
		await next();
		await untilConnector((metrics) => connectionsIn(metrics) === 1);
		// Materialize's time moves once a second, so it's soon this many milliseconds behind
		await untilConnector((metrics) => delayIn(metrics) > 10);
		await leave();
		await untilConnector((metrics) => connectionsIn(metrics) === 0);
		await untilConnector((metrics) => delayIn(metrics) === 0);
	});

	await test("is refused when a part of its filter could be left out", async () => {
		const message =
			"The filter's variable '$id' needs a type that ends in '!', or a default";
		const messages = await Array.fromAsync(
			gateway.subscribe(
				"subscription ($id: Int) { quotes(where: { id: { _gt: 0, _lt: $id } }) { key } }",
			),
		);
		assert.partialDeepStrictEqual(messages, [{ errors: [{ message }] }]);
	});

	await test("can be all an app serves, with a placeholder for its queries", async () => {
		assert.deepEqual(await gateway.query("{ no_queries_available }"), {
			data: { no_queries_available: null },
		});
	});
});
