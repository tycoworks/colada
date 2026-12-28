// A view in a database schema of its own, through a gateway and a connector to Materialize
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { options, startOnTables } from "./database.ts";

// The other table called positions is the one that's found without a schema
const TABLES = [
	"create table instruments (id int, symbol text)",
	"insert into instruments values (1, 'AAPL'), (2, 'MSFT')",
	"create table positions (id int, instrument_id int, quantity int)",
	"create schema risk",
	"create table risk.positions (id int, instrument_id int, quantity int)",
	"insert into risk.positions values (7, 1, 100), (8, 1, 300), (9, 2, 200)",
];

const SCHEMA = `
sources:
  instruments:
    primary_key: id
    columns:
      id: int4
      symbol: text
  positions:
    schema: risk
    primary_key: id
    columns:
      id: int4
      instrument_id: int4
      quantity: int4
    foreign_keys:
      instrument_id: { source: instruments, column: id }

api:
  instruments:
    source: instruments
    serve: [query, subscription]
  positions:
    source: positions
    serve: [query, subscription]
`;

let gateway: Awaited<ReturnType<typeof startOnTables>>;

async function start() {
	gateway = await startOnTables(TABLES, SCHEMA);
}

await describe("a view in a schema", options, async () => {
	before(start);
	after(() => gateway.stop());

	await test("is read by itself, and as a list", async () => {
		const request = `{
			positions(where: { quantity: { _gt: 100 } }, order_by: [{ quantity: desc }]) {
				id
				instruments { symbol }
			}
			instruments(order_by: [{ id: asc }]) {
				symbol
				positions(where: { quantity: { _gt: 100 } }) { quantity }
			}
		}`;
		assert.deepEqual(await gateway.query(request), {
			data: {
				positions: [
					{ id: 8, instruments: { symbol: "AAPL" } },
					{ id: 9, instruments: { symbol: "MSFT" } },
				],
				instruments: [
					{ symbol: "AAPL", positions: [{ quantity: 300 }] },
					{ symbol: "MSFT", positions: [{ quantity: 200 }] },
				],
			},
		});
	});

	await test("is subscribed to", async () => {
		const messages = gateway.subscribe(`subscription {
			positions(where: { quantity: { _gt: 200 } }) { operation key }
		}`);
		const insert = (key: number) => ({
			done: false,
			value: { data: { positions: [{ operation: "INSERT", key }] } },
		});
		assert.deepEqual(await messages.next(), insert(8));
		await gateway.change("insert into risk.positions values (10, 2, 400)");
		assert.deepEqual(await messages.next(), insert(10));
		await messages.return?.();
	});
});
