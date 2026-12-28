// Related rows, in queries and subscriptions, through a gateway and a connector to Materialize
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { z } from "zod";
import { options, startOnTables } from "./database.ts";

// Trade 2's position has no limits and it has no trader, trade 3 has no position, and trade 4 has neither
const TABLES = [
	"create table trades (id int, instrument_id int, trader_id int, quantity int, status text)",
	`insert into trades values
		(1, 1, 1, 10, 'Booked'), (2, 2, null, 20, 'Submitted'), (3, 3, 1, 30, 'Booked'),
		(4, null, null, 40, 'Submitted')`,
	"create table traders (id int, name text)",
	"insert into traders values (1, 'Ann')",
	"create table positions (instrument_id int, symbol text, limit_id int)",
	"insert into positions values (1, 'AAPL', 5), (2, 'MSFT', null)",
	"create table limits (id int, position_limit int)",
	"insert into limits values (5, 100)",
];

// The statuses aren't in the order of the alphabet
const SCHEMA = `
enums:
  trade_status: [Submitted, Booked]

sources:
  trades:
    primary_key: id
    columns:
      id: int4
      instrument_id: int4
      trader_id: int4
      quantity: int4
      status: trade_status
    foreign_keys:
      instrument_id: { source: positions, column: instrument_id }
      trader_id: { source: traders, column: id }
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
      limit_id: int4
    foreign_keys:
      limit_id: { source: limits, column: id }
  limits:
    primary_key: id
    columns:
      id: int4
      position_limit: int4

api:
  trades:
    source: trades
    serve: [query, subscription]
  traders:
    source: traders
    serve: [query]
  positions:
    source: positions
    serve: [query]
  my_positions:
    source: positions
    serve: [query]
  limits:
    source: limits
    serve: [query]
`;

let gateway: Awaited<ReturnType<typeof startOnTables>>;

async function start() {
	gateway = await startOnTables(TABLES, SCHEMA);
}

const Message = z.object({
	value: z.object({ data: z.object({ trades: z.array(z.unknown()) }) }),
});

await describe("a related row", options, async () => {
	before(start);
	after(() => gateway.stop());

	await test("comes inside its row, at any depth, and is null when none matches", async () => {
		const request = `{
			trades(order_by: [{ id: asc }]) {
				id
				positions { symbol limits { position_limit } }
				traders { name }
			}
		}`;
		const limits = { position_limit: 100 };
		const traders = { name: "Ann" };
		assert.deepEqual(await gateway.query(request), {
			data: {
				trades: [
					{ id: 1, positions: { symbol: "AAPL", limits }, traders },
					{ id: 2, positions: { symbol: "MSFT", limits: null }, traders: null },
					{ id: 3, positions: null, traders },
					{ id: 4, positions: null, traders: null },
				],
			},
		});
	});

	await test("belongs to the rows that a filter, sort, offset, and limit leave, by columns that aren't selected", async () => {
		const request = `{
			trades(
				where: { quantity: { _gt: 10 } }, order_by: [{ status: asc }, { quantity: desc }],
				offset: 1, limit: 2
			) { positions { symbol } }
		}`;
		assert.deepEqual(await gateway.query(request), {
			data: {
				trades: [{ positions: { symbol: "MSFT" } }, { positions: null }],
			},
		});
	});

	await test("can be asked for twice, in a fragment, or by each name its view has", async () => {
		const request = `
			{
				trades(where: { id: { _eq: 1 } }) {
					first: positions { symbol }
					second: positions { instrument_id }
					my_positions { symbol }
					traders { __typename }
					...Limits
				}
			}
			fragment Limits on trades { positions { limits { position_limit } } }
		`;
		assert.deepEqual(await gateway.query(request), {
			data: {
				trades: [
					{
						first: { symbol: "AAPL" },
						second: { instrument_id: 1 },
						my_positions: { symbol: "AAPL" },
						traders: { __typename: "traders" },
						positions: { limits: { position_limit: 100 } },
					},
				],
			},
		});
	});

	await test("sends every row it's related to, in one message, when it changes in a subscription", async () => {
		const messages = gateway.subscribe(
			"subscription { trades { key data { traders { name } } } }",
		);
		await messages.next();
		await gateway.change("update traders set name = 'Bea'");
		const message = Message.parse(await messages.next());
		const data = { traders: { name: "Bea" } };
		assert.deepEqual(
			new Set(message.value.data.trades),
			new Set([
				{ key: 1, data },
				{ key: 3, data },
			]),
		);
		await messages.return?.();
	});

	await test("comes whole with each change to its row or to itself, and is null once it's gone", async () => {
		const messages = gateway.subscribe(`subscription {
			trades(order_by: [{ id: asc }], limit: 1) {
				operation key data { quantity positions { symbol limits { position_limit } } }
			}
		}`);
		const nextIs = async (trades: unknown[]) => {
			const message = await messages.next();
			assert.deepEqual(message.value, { data: { trades } });
		};
		const symbol = "AAPL";
		const limits = { position_limit: 100 };
		const data = { quantity: 10, positions: { symbol, limits } };
		await nextIs([{ operation: "INSERT", key: 1, data }]);

		const quantity = 11;
		const changes = [
			["update trades set quantity = 11 where id = 1", { symbol, limits }],
			[
				"update limits set position_limit = 150",
				{ symbol, limits: { position_limit: 150 } },
			],
			["delete from limits", { symbol, limits: null }],
			["delete from positions where instrument_id = 1", null],
		] as const;
		for (const [change, positions] of changes) {
			await gateway.change(change);
			await nextIs([
				{ operation: "UPDATE", key: 1, data: { quantity, positions } },
			]);
		}

		await gateway.change("delete from trades where id = 1");
		const next = { quantity: 20, positions: { symbol: "MSFT", limits: null } };
		await nextIs([
			{ operation: "INSERT", key: 2, data: next },
			{ operation: "DELETE", key: 1, data: null },
		]);
		await messages.return?.();
	});
});
