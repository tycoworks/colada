// Queries, through a gateway and a connector to Materialize
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { z } from "zod";
import { options, startOnTables } from "./database.ts";

const TABLES = [
	`create table trades (id int, symbol text, "positionId" bigint, status text)`,
	`insert into trades values
		(1, 'AAPL', 9007199254740991, 'Booked'),
		(2, null, null, null)`,
	`create table every_type (
		id int, int2 int2, int8 int8, float4 float4, float8 float8, "numeric" numeric, varchar varchar,
		bpchar char(3), bool bool, uuid uuid, "timestamp" timestamp, "timestamptz" timestamptz, "date" date,
		"time" time, "interval" interval, jsonb jsonb, bytea bytea
	)`,
	`insert into every_type values (
		1, 7, 9007199254740991, 1.5, 2.25, 1234.5678, 'hello', 'ab', true,
		'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', '2026-01-01 09:30:00.5', '2026-01-01 07:30:00+00',
		'2026-01-02', '09:30:00', '1 day 02:03:04', '{"side": "buy"}', '\\x0102'
	)`,
	"create table orders (id int, symbol text, quantity int, status text)",
	`insert into orders values
		(1, 'MSFT', 20, 'Booked'), (2, 'AAPL', null, 'Submitted'), (3, 'AAPL', 10, null),
		(4, 'GOOG', 30, 'Submitted')`,
	`create view many as select generate_series(1, 200000) as id`,
	`create view not_numbers as
		select 1 as id, 'NaN'::numeric as "numeric", '-Infinity'::float8 as float8, 'NaN'::float4 as float4`,
];

const SCHEMA = `
enums:
  trade_status: [Submitted, Booked]

sources:
  trades:
    primary_key: id
    columns:
      id: int4
      symbol: text
      positionId: int8
      status: trade_status
  every_type:
    primary_key: id
    columns:
      id: int4
      int2: int2
      int8: int8
      float4: float4
      float8: float8
      numeric: numeric
      varchar: varchar
      bpchar: bpchar
      bool: bool
      uuid: uuid
      timestamp: timestamp
      timestamptz: timestamptz
      date: date
      time: time
      interval: interval
      jsonb: jsonb
      bytea: bytea
    foreign_keys:
      id: { source: trades, column: id }
  orders:
    primary_key: id
    columns:
      id: int4
      symbol: text
      quantity: int4
      status: trade_status
  many:
    primary_key: id
    columns:
      id: int4
  not_numbers:
    primary_key: id
    columns:
      id: int4
      numeric: numeric
      float8: float8
      float4: float4
  missing:
    primary_key: id
    columns:
      id: int4

api:
  trades:
    source: trades
    serve: [query]
  same_trades:
    source: trades
    serve: [query]
  every_type:
    source: every_type
    serve: [query]
  orders:
    source: orders
    serve: [query]
  many:
    source: many
    serve: [query]
  not_numbers:
    source: not_numbers
    serve: [query]
  missing:
    source: missing
    serve: [query]
  live:
    source: every_type
    serve: [subscription]
`;

// The row of every type, as clients get it
const EVERY_VALUE = {
	int2: 7,
	int8: 9007199254740991,
	float4: 1.5,
	float8: 2.25,
	numeric: 1234.5678,
	varchar: "hello",
	bpchar: "ab",
	bool: true,
	uuid: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
	timestamp: "2026-01-01T09:30:00.5",
	timestamptz: "2026-01-01T07:30:00+00:00",
	date: "2026-01-02",
	time: "09:30:00",
	interval: "1 day 02:03:04",
	jsonb: { side: "buy" },
	bytea: "\\x0102",
};

type Gateway = Awaited<ReturnType<typeof startOnTables>>;

let query: Gateway["query"];
let subscribe: Gateway["subscribe"];
let stop: () => Promise<void>;

async function start() {
	({ query, subscribe, stop } = await startOnTables(TABLES, SCHEMA));
}

const Answer = z.object({
	data: z.record(z.string(), z.array(z.unknown())),
});

// Each source's rows, which come in no particular order
async function rowsOf(request: string) {
	const { data } = Answer.parse(await query(request));
	return Object.fromEntries(
		Object.entries(data).map(([source, rows]) => [source, new Set(rows)]),
	);
}

await describe("a query", options, async () => {
	before(start);
	after(() => stop());

	await test("gives each source's rows, by each name its view has", async () => {
		const request = `{
			trades { id symbol positionId status }
			same_trades { id symbol }
		}`;
		assert.deepEqual(await rowsOf(request), {
			trades: new Set([
				{
					id: 1,
					symbol: "AAPL",
					positionId: 9007199254740991,
					status: "Booked",
				},
				{ id: 2, symbol: null, positionId: null, status: null },
			]),
			same_trades: new Set([
				{ id: 1, symbol: "AAPL" },
				{ id: 2, symbol: null },
			]),
		});
	});

	await test("can select a column twice, in a fragment, or not at all", async () => {
		const request = `
			{
				trades { first: symbol second: symbol ...Status }
				every_type { __typename }
			}
			fragment Status on trades { status id @skip(if: true) }
		`;
		assert.deepEqual(await rowsOf(request), {
			trades: new Set([
				{ first: "AAPL", second: "AAPL", status: "Booked" },
				{ first: null, second: null, status: null },
			]),
			every_type: new Set([{ __typename: "every_type" }]),
		});
	});

	await test("gives each type of value as JSON", async () => {
		const columns = Object.keys(EVERY_VALUE).join(" ");
		assert.deepEqual(await rowsOf(`{ every_type { ${columns} } }`), {
			every_type: new Set([EVERY_VALUE]),
		});
	});

	await test("gives each type of value in a list", async () => {
		const columns = Object.keys(EVERY_VALUE).join(" ");
		const request = `{ trades(order_by: [{ id: asc }]) { every_type { ${columns} } } }`;
		assert.deepEqual(await query(request), {
			data: { trades: [{ every_type: [EVERY_VALUE] }, { every_type: [] }] },
		});
	});

	await test("gives each type of value in a subscription", async () => {
		const columns = Object.keys(EVERY_VALUE).join(" ");
		const messages = subscribe(
			`subscription { live { key data { ${columns} } } }`,
		);
		assert.deepEqual((await messages.next()).value, {
			data: { live: [{ key: 1, data: EVERY_VALUE }] },
		});
		await messages.return?.();
	});

	await test("can find a row by each type of value, as it's given", async () => {
		const request = `query ($same: every_type_bool_exp, $different: every_type_bool_exp) {
			same: every_type(where: $same) { id }
			different: every_type(where: $different) { id }
		}`;
		for (const [column, value] of Object.entries(EVERY_VALUE)) {
			const variables = {
				same: { [column]: { _eq: value } },
				different: { [column]: { _neq: value } },
			};
			assert.deepEqual(
				await query(request, { variables }),
				{ data: { same: [{ id: 1 }], different: [] } },
				column,
			);
		}
	});

	await test("gives NaN and infinity as text, which GraphQL's Float can't hold", async () => {
		assert.partialDeepStrictEqual(
			await query("{ not_numbers { numeric float8 float4 } }"),
			{
				data: {
					not_numbers: [{ numeric: "NaN", float8: "-Infinity", float4: null }],
				},
				errors: [{ path: ["not_numbers", 0, "float4"] }],
			},
		);
	});

	await test("sorts rows each way, with nulls first or last", async () => {
		const request = `{
			asc: orders(order_by: [{ quantity: asc }]) { id }
			asc_nulls_first: orders(order_by: [{ quantity: asc_nulls_first }]) { id }
			asc_nulls_last: orders(order_by: [{ quantity: asc_nulls_last }]) { id }
			desc: orders(order_by: [{ quantity: desc }]) { id }
			desc_nulls_first: orders(order_by: [{ quantity: desc_nulls_first }]) { id }
			desc_nulls_last: orders(order_by: [{ quantity: desc_nulls_last }]) { id }
		}`;
		assert.deepEqual(await query(request), {
			data: {
				asc: [{ id: 3 }, { id: 1 }, { id: 4 }, { id: 2 }],
				asc_nulls_first: [{ id: 2 }, { id: 3 }, { id: 1 }, { id: 4 }],
				asc_nulls_last: [{ id: 3 }, { id: 1 }, { id: 4 }, { id: 2 }],
				desc: [{ id: 2 }, { id: 4 }, { id: 1 }, { id: 3 }],
				desc_nulls_first: [{ id: 2 }, { id: 4 }, { id: 1 }, { id: 3 }],
				desc_nulls_last: [{ id: 4 }, { id: 1 }, { id: 3 }, { id: 2 }],
			},
		});
	});

	await test("sorts by several columns in turn, then skips rows and stops at a limit", async () => {
		const request = `{
			sorted: orders(order_by: [{ symbol: asc }, { id: desc }]) { symbol id }
			page: orders(order_by: [{ symbol: asc }, { id: desc }], limit: 2, offset: 1) { id }
			none: orders(limit: 0) { id }
			nulls: orders(order_by: null, limit: null, offset: null) { __typename }
		}`;
		assert.deepEqual(await query(request), {
			data: {
				sorted: [
					{ symbol: "AAPL", id: 3 },
					{ symbol: "AAPL", id: 2 },
					{ symbol: "GOOG", id: 4 },
					{ symbol: "MSFT", id: 1 },
				],
				page: [{ id: 2 }, { id: 4 }],
				none: [],
				nulls: Array(4).fill({ __typename: "orders" }),
			},
		});
	});

	await test("takes variables for how to sort, and for which fields to give", async () => {
		const request = `query ($order: [orders_order_by!], $priced: Boolean!) {
			orders(order_by: $order, limit: 1) { id symbol @skip(if: $priced) quantity @include(if: $priced) }
		}`;
		const order = [{ symbol: "asc" }, { id: "desc" }];
		const ask = (priced: boolean) =>
			query(request, { variables: { order, priced } });
		assert.deepEqual(await ask(true), {
			data: { orders: [{ id: 3, quantity: 10 }] },
		});
		assert.deepEqual(await ask(false), {
			data: { orders: [{ id: 3, symbol: "AAPL" }] },
		});
	});

	await test("sorts an enum in its own order, not the alphabet's", async () => {
		const request = `{
			asc: orders(order_by: [{ status: asc }, { id: asc }]) { id }
			desc: orders(order_by: [{ status: desc_nulls_last }, { id: asc }], limit: 1) { id }
		}`;
		assert.deepEqual(await query(request), {
			data: {
				asc: [{ id: 2 }, { id: 4 }, { id: 1 }, { id: 3 }],
				desc: [{ id: 1 }],
			},
		});
	});

	await test("refuses to sort by several columns in one object, which have no order", async () => {
		assert.partialDeepStrictEqual(
			await query("{ orders(order_by: [{ symbol: asc, id: desc }]) { id } }"),
			{ errors: [{ extensions: { code: "GRAPHQL_VALIDATION_FAILED" } }] },
		);
	});

	await test("refuses a negative limit or offset, and tells the client", async () => {
		for (const argument of ["limit", "offset"]) {
			assert.partialDeepStrictEqual(
				await query(`{ orders(${argument}: -1) { id } }`),
				{ errors: [{ message: `'${argument}' can't be negative` }] },
			);
		}
	});

	await test("can give a lot of rows", async () => {
		const { many } = await rowsOf("{ many { id } }");
		assert.equal(many.size, 200_000);
	});

	await test("that fails doesn't tell the client why", async () => {
		assert.partialDeepStrictEqual(await query("{ missing { id } }"), {
			data: null,
			errors: [{ message: "Unexpected error.", path: ["missing"] }],
		});
	});

	await test("is refused for a name that only serves subscriptions", async () => {
		assert.partialDeepStrictEqual(await query("{ live { id } }"), {
			errors: [{ message: 'Cannot query field "live" on type "Query".' }],
		});
	});
});
