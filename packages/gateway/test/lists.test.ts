// Lists of related rows, in queries, through a gateway and a connector to Materialize
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { options, startOnTables } from "./database.ts";

// Position 3 has no trades and no limits, and trade 9 has no fills and no position. A trade's key is text, and
// trade 1 shares its key with a position and a limit. A limit is on a symbol, which isn't a position's key.
const TABLES = [
	"create table traders (id int, name text)",
	"insert into traders values (1, 'Ann'), (2, 'Bea')",
	"create table positions (instrument_id int, symbol text, trader_id int)",
	"insert into positions values (1, 'MSFT', 1), (2, 'AAPL', 1), (3, 'IBM', null)",
	"create table trades (id text, instrument_id int, trader_id int, quantity int, status text)",
	`insert into trades values
		('1', 1, 1, 10, 'Booked'), ('2', 1, 2, 20, 'Submitted'), ('3', 1, 1, 30, 'Booked'),
		('4', 2, 2, 40, 'Booked'), ('5', 2, null, 50, 'Submitted'), ('9', null, 1, 90, 'Booked')`,
	"create table fills (id int, trade_id text, price numeric)",
	"insert into fills values (1, '1', 1.5), (2, '1', 1.25), (3, '4', 2)",
	"create table limits (id int, symbol text, position_limit int)",
	"insert into limits values (1, 'MSFT', 100), (2, 'MSFT', 200), (3, 'AAPL', 300)",
];

// The statuses aren't in the order of the alphabet
const SCHEMA = `
enums:
  trade_status: [Submitted, Booked]

sources:
  traders:
    primary_key: id
    columns:
      id: int4
      name: text
  positions:
    primary_key: instrument_id
    columns:
      instrument_id: int4
      symbol: text
      trader_id: int4
    foreign_keys:
      trader_id: { source: traders, column: id }
  trades:
    primary_key: id
    columns:
      id: text
      instrument_id: int4
      trader_id: int4
      quantity: int4
      status: trade_status
    foreign_keys:
      instrument_id: { source: positions, column: instrument_id }
      trader_id: { source: traders, column: id }
  fills:
    primary_key: id
    columns:
      id: int4
      trade_id: text
      price: numeric
    foreign_keys:
      trade_id: { source: trades, column: id }
  limits:
    primary_key: id
    columns:
      id: int4
      symbol: text
      position_limit: int4
    foreign_keys:
      symbol: { source: positions, column: symbol }

api:
  traders:
    source: traders
    serve: [query]
  positions:
    source: positions
    serve: [query]
  trades:
    source: trades
    serve: [query]
  fills:
    source: fills
    serve: [query]
  limits:
    source: limits
    serve: [query]
`;

let gateway: Awaited<ReturnType<typeof startOnTables>>;

async function start() {
	gateway = await startOnTables(TABLES, SCHEMA);
}

await describe("a list in a row", options, async () => {
	before(start);
	after(() => gateway.stop());

	await test("holds the rows that match its own row, in order, and none when none match", async () => {
		const request = `{
			positions(order_by: [{ symbol: asc }]) {
				symbol
				trades(order_by: [{ quantity: desc }]) { id quantity }
			}
		}`;
		assert.deepEqual(await gateway.query(request), {
			data: {
				positions: [
					{
						symbol: "AAPL",
						trades: [
							{ id: "5", quantity: 50 },
							{ id: "4", quantity: 40 },
						],
					},
					{ symbol: "IBM", trades: [] },
					{
						symbol: "MSFT",
						trades: [
							{ id: "3", quantity: 30 },
							{ id: "2", quantity: 20 },
							{ id: "1", quantity: 10 },
						],
					},
				],
			},
		});
	});

	await test("takes a filter, sort, offset, and limit for each row, by columns that aren't selected", async () => {
		const request = `query ($more: Int!, $limit: Int) {
			positions(where: { instrument_id: { _lt: 3 } }, order_by: [{ instrument_id: desc }], limit: 2) {
				trades(
					where: { quantity: { _gt: $more } }, order_by: [{ status: asc }, { quantity: desc }],
					offset: 1, limit: $limit
				) { id }
			}
		}`;
		const ask = (more: number, limit: number | null) =>
			gateway.query(request, { variables: { more, limit } });
		const trades = (...ids: string[]) => ({
			trades: ids.map((id) => ({ id })),
		});
		assert.deepEqual(await ask(0, 1), {
			data: { positions: [trades("4"), trades("3")] },
		});
		assert.deepEqual(await ask(0, null), {
			data: { positions: [trades("4"), trades("3", "1")] },
		});
		assert.deepEqual(await ask(20, 5), {
			data: { positions: [trades("4"), trades()] },
		});
	});

	await test("can be in another list, beside one, or in a related row, with related rows of its own", async () => {
		const request = `{
			trades(where: { id: { _in: ["1", "5", "9"] } }, order_by: [{ id: asc }]) {
				id
				positions {
					symbol
					limits(order_by: [{ id: asc }]) { position_limit positions { instrument_id } }
					trades(order_by: [{ id: desc }], limit: 2) {
						id
						traders { name }
						fills(order_by: [{ price: asc }]) { id price }
					}
				}
				fills(order_by: [{ id: asc }]) { id trades { traders { name } } }
			}
		}`;
		const traders = { name: "Ann" };
		assert.deepEqual(await gateway.query(request), {
			data: {
				trades: [
					{
						id: "1",
						positions: {
							symbol: "MSFT",
							limits: [
								{ position_limit: 100, positions: { instrument_id: 1 } },
								{ position_limit: 200, positions: { instrument_id: 1 } },
							],
							trades: [
								{ id: "3", traders, fills: [] },
								{ id: "2", traders: { name: "Bea" }, fills: [] },
							],
						},
						fills: [
							{ id: 1, trades: { traders } },
							{ id: 2, trades: { traders } },
						],
					},
					{
						id: "5",
						positions: {
							symbol: "AAPL",
							limits: [
								{ position_limit: 300, positions: { instrument_id: 2 } },
							],
							trades: [
								{ id: "5", traders: null, fills: [] },
								{
									id: "4",
									traders: { name: "Bea" },
									fills: [{ id: 3, price: 2 }],
								},
							],
						},
						fills: [],
					},
					{ id: "9", positions: null, fills: [] },
				],
			},
		});
	});

	await test("goes as deep as the request does, without mixing up rows that share a key", async () => {
		const request = `{
			traders(order_by: [{ id: asc }]) {
				positions(order_by: [{ instrument_id: asc }]) {
					instrument_id
					trades(order_by: [{ id: asc }]) {
						id
						fills(order_by: [{ id: asc }]) { id }
					}
					limits(order_by: [{ id: asc }]) { id }
				}
				trades(order_by: [{ id: asc }]) { id fills(limit: 1, order_by: [{ id: desc }]) { id } }
			}
		}`;
		assert.deepEqual(await gateway.query(request), {
			data: {
				traders: [
					{
						positions: [
							{
								instrument_id: 1,
								trades: [
									{ id: "1", fills: [{ id: 1 }, { id: 2 }] },
									{ id: "2", fills: [] },
									{ id: "3", fills: [] },
								],
								limits: [{ id: 1 }, { id: 2 }],
							},
							{
								instrument_id: 2,
								trades: [
									{ id: "4", fills: [{ id: 3 }] },
									{ id: "5", fills: [] },
								],
								limits: [{ id: 3 }],
							},
						],
						trades: [
							{ id: "1", fills: [{ id: 2 }] },
							{ id: "3", fills: [] },
							{ id: "9", fills: [] },
						],
					},
					{
						positions: [],
						trades: [
							{ id: "2", fills: [] },
							{ id: "4", fills: [{ id: 3 }] },
						],
					},
				],
			},
		});
	});

	await test("comes whole under each row it's related to, with the lists inside it", async () => {
		const request = `{
			trades(where: { id: { _in: ["1", "2"] } }, order_by: [{ id: asc }]) {
				id
				positions {
					trades(where: { id: { _neq: "3" } }, order_by: [{ id: asc }]) {
						id
						fills(order_by: [{ id: asc }]) { id }
					}
				}
			}
		}`;
		const positions = {
			trades: [
				{ id: "1", fills: [{ id: 1 }, { id: 2 }] },
				{ id: "2", fills: [] },
			],
		};
		assert.deepEqual(await gateway.query(request), {
			data: {
				trades: [
					{ id: "1", positions },
					{ id: "2", positions },
				],
			},
		});
	});

	await test("can be asked for twice, or in a fragment, with the same arguments", async () => {
		const request = `
			query ($id: Int!) {
				positions(where: { instrument_id: { _eq: 2 } }) {
					first: limits(where: { id: { _eq: $id } }) { id }
					second: limits(where: { id: { _eq: 3 } }) { position_limit }
					...Limits
				}
			}
			fragment Limits on positions { limits(where: { id: { _eq: $id } }) { __typename } }
		`;
		assert.deepEqual(await gateway.query(request, { variables: { id: 3 } }), {
			data: {
				positions: [
					{
						first: [{ id: 3 }],
						second: [{ position_limit: 300 }],
						limits: [{ __typename: "limits" }],
					},
				],
			},
		});
	});

	await test("is refused twice with different arguments, or with a negative limit, and tells the client", async () => {
		const refusals = [
			[
				"first: trades(limit: 1) { id } second: trades(limit: 2) { id }",
				"'positions' can't have 'trades' twice with different arguments",
			],
			["trades(limit: -1) { id }", "'limit' can't be negative"],
		];
		for (const [fields, message] of refusals) {
			assert.partialDeepStrictEqual(
				await gateway.query(`{ positions { ${fields} } }`),
				{ errors: [{ message }] },
			);
		}
	});
});
