// Lists of related rows, in subscriptions, through a gateway and a connector to Materialize
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { options, startOnTables } from "./database.ts";

// A position is the total of its trades, so one change can reach both. Trade 4 has no fills. A limit is on a symbol,
// which isn't a position's key, and no position has the last one's.
const TABLES = [
	"create table instruments (id int, symbol text)",
	"insert into instruments values (1, 'MSFT'), (2, 'AAPL'), (3, 'IBM')",
	"create table traders (id int, name text)",
	"insert into traders values (1, 'Ann')",
	"create table trades (id text, instrument_id int, trader_id int, quantity int, status text)",
	`insert into trades values
		('1', 1, 1, 10, 'Booked'), ('2', 1, 1, 20, 'Pending'), ('4', 2, null, 40, 'Booked')`,
	"create table fills (id int, trade_id text, price numeric)",
	"insert into fills values (1, '1', 1.5), (2, '1', 1.25), (3, '2', 2)",
	"create table limits (id int, symbol text, position_limit int)",
	"insert into limits values (1, 'MSFT', 100), (2, 'AAPL', 200), (3, 'IBM', 300)",
	`create view positions as select instrument_id, symbol, sum(quantity)::int4 as quantity
		from trades join instruments on instruments.id = instrument_id
		group by instrument_id, symbol`,
	"create view requests as select id, instrument_id from trades where status = 'Pending'",
];

const SCHEMA = `
enums:
  trade_status: [Pending, Booked]

sources:
  instruments:
    primary_key: id
    columns:
      id: int4
      symbol: text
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
      quantity: int4
    foreign_keys:
      instrument_id: { source: instruments, column: id }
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
  requests:
    primary_key: id
    columns:
      id: text
      instrument_id: int4
    foreign_keys:
      instrument_id: { source: positions, column: instrument_id }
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
  instruments:
    source: instruments
    serve: [subscription]
  positions:
    source: positions
    serve: [subscription]
  traders:
    source: traders
    serve: [query]
  data:
    source: traders
    serve: [query]
  limits:
    source: limits
    serve: [query]
  trades:
    source: trades
    serve: [subscription]
  requests:
    source: requests
    serve: [query]
  fills:
    source: fills
    serve: [query]
`;

let gateway: Awaited<ReturnType<typeof startOnTables>>;

async function start() {
	gateway = await startOnTables(TABLES, SCHEMA);
}

// Subscribes, and checks the updates in each message, which can come in any order
function subscribe(
	source: string,
	request: string,
	takes = "",
	variables: Record<string, unknown> = {},
) {
	const messages = gateway.subscribe(
		`subscription ${takes} { ${source}${request} }`,
		variables,
	);
	return {
		nextIs: async (updates: unknown[]) => {
			const message = await messages.next();
			const expected = { data: { [source]: updates } };
			assert.deepEqual(inOrder(message.value), inOrder(expected));
		},
		leave: () => messages.return?.(),
	};
}

// Puts every list in the same order, at any depth
function inOrder(value: unknown): unknown {
	return JSON.parse(JSON.stringify(value), (_name, one: unknown) =>
		Array.isArray(one)
			? one.toSorted((a, b) =>
					JSON.stringify(a).localeCompare(JSON.stringify(b)),
				)
			: one,
	);
}

// What an update has beside its data
type Beside = Record<string, unknown>;

const insert = (key: unknown, data: unknown, beside?: Beside) => ({
	operation: "INSERT",
	key,
	data,
	...beside,
});

const update = (key: unknown, data: unknown, beside?: Beside) => ({
	operation: "UPDATE",
	key,
	data,
	...beside,
});

const remove = (key: unknown, beside?: Beside) => ({
	operation: "DELETE",
	key,
	data: null,
	...beside,
});

// Nothing changed in the row itself
const changedInside = (key: unknown, beside: Beside) =>
	update(key, null, beside);

await describe("a list in a subscription", { skip: options.skip }, async () => {
	beforeEach(start);
	afterEach(() => gateway.stop());

	await test(
		"starts as its rows, inside the ones they belong to, at any depth",
		options,
		async () => {
			const { nextIs, leave } = subscribe(
				"instruments",
				`(where: { id: { _in: [1, 3] } }) {
				operation key data { symbol }
				positions {
					operation key data { quantity }
					trades(order_by: [{ quantity: desc }], limit: 2) {
						operation key data { quantity traders { name } }
						fills(where: { price: { _gt: 1.3 } }) { operation key data { price } }
					}
				}
			}`,
			);
			const traders = { name: "Ann" };
			const trades = [
				insert(
					"1",
					{ quantity: 10, traders },
					{ fills: [insert(1, { price: 1.5 })] },
				),
				insert(
					"2",
					{ quantity: 20, traders },
					{ fills: [insert(3, { price: 2 })] },
				),
			];
			const positions = [insert(1, { quantity: 30 }, { trades })];
			await nextIs([
				insert(1, { symbol: "MSFT" }, { positions }),
				insert(3, { symbol: "IBM" }, { positions: [] }),
			]);
			await leave();
		},
	);

	await test(
		"sends only the rows that change, inside rows with no data when those didn't",
		options,
		async () => {
			const { nextIs, leave } = subscribe(
				"positions",
				`(where: { instrument_id: { _eq: 1 } }) {
				operation key data { quantity }
				trades(order_by: [{ quantity: desc }]) {
					operation key data { quantity }
					fills { operation key data { price } }
				}
			}`,
			);
			const fills = [insert(1, { price: 1.5 }), insert(2, { price: 1.25 })];
			const trades = [
				insert("1", { quantity: 10 }, { fills }),
				insert("2", { quantity: 20 }, { fills: [insert(3, { price: 2 })] }),
			];
			await nextIs([insert(1, { quantity: 30 }, { trades })]);

			await gateway.change("update fills set price = 3 where id = 3");
			const changed = changedInside("2", { fills: [update(3, { price: 3 })] });
			await nextIs([changedInside(1, { trades: [changed] })]);

			// It's first in the list, and changes the position's total too
			await gateway.change(
				"insert into trades values ('5', 1, 1, 50, 'Booked')",
			);
			const added = insert("5", { quantity: 50 }, { fills: [] });
			await nextIs([update(1, { quantity: 80 }, { trades: [added] })]);
			await leave();
		},
	);

	await test(
		"sends a delete for a row that its limit pushes out",
		options,
		async () => {
			const { nextIs, leave } = subscribe(
				"positions",
				`(where: { instrument_id: { _eq: 1 } }) {
				key operation data { instrument_id }
				trades(order_by: [{ quantity: desc }], limit: 1) { operation key data { quantity } }
			}`,
			);
			const data = { instrument_id: 1 };
			await nextIs([
				insert(1, data, { trades: [insert("2", { quantity: 20 })] }),
			]);
			await gateway.change(
				"insert into trades values ('5', 1, 1, 50, 'Booked')",
			);
			const trades = [insert("5", { quantity: 50 }), remove("2")];
			await nextIs([changedInside(1, { trades })]);
			await leave();
		},
	);

	await test(
		"comes and goes whole, with a row that moves into its limit and the one it replaces",
		options,
		async () => {
			const { nextIs, leave } = subscribe(
				"positions",
				`(order_by: [{ quantity: desc }], limit: 1) {
				operation key data { quantity }
				trades { operation key data { quantity } }
			}`,
			);
			const apple = [insert("4", { quantity: 40 })];
			await nextIs([insert(2, { quantity: 40 }, { trades: apple })]);

			await gateway.change(
				"insert into trades values ('5', 1, 1, 50, 'Booked')",
			);
			const microsoft = [
				insert("1", { quantity: 10 }),
				insert("2", { quantity: 20 }),
				insert("5", { quantity: 50 }),
			];
			await nextIs([
				insert(1, { quantity: 80 }, { trades: microsoft }),
				remove(2, { trades: [remove("4")] }),
			]);
			await leave();
		},
	);

	await test(
		"sends a row that moves as a delete and an insert, and a row that goes with everything in it",
		options,
		async () => {
			const { nextIs, leave } = subscribe(
				"positions",
				`{
				operation key data { quantity }
				trades { operation key data { quantity } fills { operation key data { price } } }
			}`,
			);
			const fills = [insert(1, { price: 1.5 }), insert(2, { price: 1.25 })];
			const moving = insert("1", { quantity: 10 }, { fills });
			const second = insert(
				"2",
				{ quantity: 20 },
				{ fills: [insert(3, { price: 2 })] },
			);
			const fourth = insert("4", { quantity: 40 }, { fills: [] });
			await nextIs([
				insert(1, { quantity: 30 }, { trades: [moving, second] }),
				insert(2, { quantity: 40 }, { trades: [fourth] }),
			]);

			await gateway.change(
				"update trades set instrument_id = 2 where id = '1'",
			);
			const moved = remove("1", { fills: [remove(1), remove(2)] });
			await nextIs([
				update(1, { quantity: 20 }, { trades: [moved] }),
				update(2, { quantity: 50 }, { trades: [moving] }),
			]);

			await gateway.change("delete from trades where instrument_id = 1");
			const closed = remove("2", { fills: [remove(3)] });
			await nextIs([remove(1, { trades: [closed] })]);
			await leave();
		},
	);

	await test(
		"has other rows once the column they match changes",
		options,
		async () => {
			const { nextIs, leave } = subscribe(
				"positions",
				`(where: { instrument_id: { _eq: 1 } }) {
				operation key data { symbol }
				limits { operation key data { position_limit } }
			}`,
			);
			const limits = [insert(1, { position_limit: 100 })];
			await nextIs([insert(1, { symbol: "MSFT" }, { limits })]);

			await gateway.change(
				"update instruments set symbol = 'IBM' where id = 1",
			);
			const changed = [remove(1), insert(3, { position_limit: 300 })];
			await nextIs([update(1, { symbol: "IBM" }, { limits: changed })]);
			await leave();
		},
	);

	await test(
		"takes variables for its filter, and follows rows into and out of it",
		options,
		async () => {
			const { nextIs, leave } = subscribe(
				"positions",
				`(where: { instrument_id: { _eq: 1 } }) {
				key
				trades(where: { status: { _eq: $booked } }) { operation key data { status } }
			}`,
				"($booked: trade_status!)",
				{ booked: "Booked" },
			);
			const booked = { status: "Booked" };
			await nextIs([{ key: 1, trades: [insert("1", booked)] }]);
			await gateway.change(
				"update trades set status = 'Booked' where id = '2'",
			);
			await nextIs([{ key: 1, trades: [insert("2", booked)] }]);
			await gateway.change(
				"update trades set status = 'Pending' where id = '1'",
			);
			await nextIs([{ key: 1, trades: [remove("1")] }]);
			await leave();
		},
	);

	await test(
		"changes together with another, when one change reaches both",
		options,
		async () => {
			const { nextIs, leave } = subscribe(
				"positions",
				`(where: { instrument_id: { _eq: 1 } }) {
				key
				trades(where: { status: { _eq: Booked } }) { operation key }
				requests { operation key }
			}`,
			);
			const first = {
				trades: [{ operation: "INSERT", key: "1" }],
				requests: [{ operation: "INSERT", key: "2" }],
			};
			await nextIs([{ key: 1, ...first }]);

			await gateway.change(
				"update trades set status = 'Booked' where id = '2'",
			);
			const booked = {
				trades: [{ operation: "INSERT", key: "2" }],
				requests: [{ operation: "DELETE", key: "2" }],
			};
			await nextIs([{ key: 1, ...booked }]);
			await leave();
		},
	);

	await test(
		"can be beside another, in several rows at once",
		options,
		async () => {
			const { nextIs, leave } = subscribe(
				"positions",
				`{
				operation key data { instrument_id } again: data { quantity }
				trades(where: { quantity: { _gt: 10 } }) { key }
				limits { operation key data { position_limit } }
			}`,
			);
			const limit = (position_limit: number) => ({ position_limit });
			await nextIs([
				insert(
					1,
					{ instrument_id: 1 },
					{
						again: { quantity: 30 },
						trades: [{ key: "2" }],
						limits: [insert(1, limit(100))],
					},
				),
				insert(
					2,
					{ instrument_id: 2 },
					{
						again: { quantity: 40 },
						trades: [{ key: "4" }],
						limits: [insert(2, limit(200))],
					},
				),
			]);
			await gateway.change("update limits set position_limit = 300");
			const unchanged = { again: null, trades: [] };
			await nextIs([
				changedInside(1, { ...unchanged, limits: [update(1, limit(300))] }),
				changedInside(2, { ...unchanged, limits: [update(2, limit(300))] }),
			]);
			await leave();
		},
	);

	await test(
		"doesn't get in the way of a related row called data",
		options,
		async () => {
			const { nextIs, leave } = subscribe(
				"trades",
				`(where: { id: { _eq: "1" } }) { data { data { name } } fills { key } }`,
			);
			const fills = [{ key: 1 }, { key: 2 }];
			await nextIs([{ data: { data: { name: "Ann" } }, fills }]);
			await leave();
		},
	);

	await test("can be all that's selected", options, async () => {
		const { nextIs, leave } = subscribe(
			"trades",
			"(where: { quantity: { _lt: 20 } }) { fills(where: { id: { _eq: 1 } }) { key } }",
		);
		await nextIs([{ fills: [{ key: 1 }] }]);
		await gateway.change("update trades set quantity = 11 where id = '1'");
		await gateway.change("delete from fills where id = 1");
		await nextIs([{ fills: [{ key: 1 }] }]);
		await leave();
	});

	await test(
		"is refused inside data, and tells the client",
		options,
		async () => {
			const requests = [
				"subscription { positions { data { trades { id } } } }",
				"subscription { trades { data { ...Trade } } } fragment Trade on trades { positions { trades { id } } }",
			];
			for (const request of requests) {
				const messages = await Array.fromAsync(gateway.subscribe(request));
				const message =
					"A subscription has 'trades' beside 'data', and not inside it";
				assert.partialDeepStrictEqual(messages, [{ errors: [{ message }] }]);
			}
		},
	);
});
