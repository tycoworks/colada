// Filters, through a gateway and a connector to Materialize
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { z } from "zod";
import { options, startOnTables } from "./database.ts";

// The statuses aren't in the order of the alphabet, and the database pads each side with spaces
const TABLES = [
	"create table trades (id int, symbol text, quantity int, status text, side char(6))",
	`insert into trades values
		(1, 'AAPL', 100, 'Submitted', 'Buy'), (2, 'amzn', 5, 'Booked', 'Sell'),
		(3, 'MSFT', 50, 'Cancelled', 'Buy'), (4, null, null, null, null)`,
	"create table exact (id int, int8 int8, numeric numeric, jsonb jsonb)",
	`insert into exact values
		(1, 9007199254740992, 0.1234567890123456789, '"buy"'),
		(2, 9007199254740993, 0.1234567890123456788, '["buy", null]'),
		(3, null, null, '{"side": "buy"}')`,
];

const SCHEMA = `
enums:
  trade_status: [Submitted, Booked, Cancelled]

sources:
  trades:
    primary_key: id
    columns:
      id: int4
      symbol: text
      quantity: int4
      status: trade_status
      side: bpchar
  exact:
    primary_key: id
    columns:
      id: int4
      int8: int8
      numeric: numeric
      jsonb: jsonb

api:
  trades:
    source: trades
    serve: [query]
  exact:
    source: exact
    serve: [query]
`;

// The trades that match each filter
const MATCHES = [
	["{}", [1, 2, 3, 4]],

	['{ symbol: { _eq: "AAPL" } }', [1]],
	['{ symbol: { _neq: "AAPL" } }', [2, 3]],
	["{ quantity: { _gt: 50 } }", [1]],
	["{ quantity: { _gte: 50 } }", [1, 3]],
	["{ quantity: { _lt: 50 } }", [2]],
	["{ quantity: { _lte: 50 } }", [2, 3]],
	["{ quantity: { _in: [5, 100] } }", [1, 2]],
	["{ quantity: { _nin: [5, 100] } }", [3]],
	["{ quantity: { _in: [] } }", []],
	["{ quantity: { _nin: [] } }", [1, 2, 3, 4]],
	["{ quantity: { _is_null: true } }", [4]],
	["{ quantity: { _is_null: false } }", [1, 2, 3]],

	['{ symbol: { _like: "A%" } }', [1]],
	['{ symbol: { _nlike: "A%" } }', [2, 3]],
	['{ symbol: { _ilike: "A%" } }', [1, 2]],
	['{ symbol: { _nilike: "A%" } }', [3]],
	['{ symbol: { _regex: "^A.*L$" } }', [1]],
	['{ symbol: { _nregex: "^A.*L$" } }', [2, 3]],
	['{ symbol: { _iregex: "^a" } }', [1, 2]],
	['{ symbol: { _niregex: "^a" } }', [3]],

	['{ side: { _like: "Buy" } }', [1, 3]],
	['{ side: { _nlike: "Buy" } }', [2]],
	['{ side: { _ilike: "buy" } }', [1, 3]],
	['{ side: { _nilike: "buy" } }', [2]],
	['{ side: { _regex: "y$" } }', [1, 3]],
	['{ side: { _nregex: "y$" } }', [2]],
	['{ side: { _iregex: "Y$" } }', [1, 3]],
	['{ side: { _niregex: "Y$" } }', [2]],

	["{ status: { _eq: Booked } }", [2]],
	["{ status: { _in: [Booked, Cancelled] } }", [2, 3]],
	["{ status: { _gt: Submitted } }", [2, 3]],
	["{ status: { _lte: Booked } }", [1, 2]],
	["{ _not: { status: { _gt: Cancelled } } }", [1, 2, 3]],

	["{ quantity: { _gt: 5, _lt: 100 } }", [3]],
	['{ quantity: { _gt: 5 }, symbol: { _like: "A%" } }', [1]],
	["{ _and: [{ quantity: { _gt: 5 } }, { quantity: { _lt: 100 } }] }", [3]],
	[
		"{ _or: [{ quantity: { _eq: 5 } }, { status: { _is_null: true } }] }",
		[2, 4],
	],
	["{ id: { _gt: 1 }, _or: [{ id: { _eq: 1 } }, { id: { _eq: 2 } }] }", [2]],
	["{ _not: { quantity: { _gt: 5, _lt: 100 } } }", [1, 2]],
	["{ _not: { _not: { quantity: { _eq: 5 } } } }", [2]],
	["{ _and: [] }", [1, 2, 3, 4]],
	["{ _or: [] }", []],
	["{ _not: {} }", []],

	[`{ symbol: { _eq: "' or true --" } }`, []],
] as const;

let gateway: Awaited<ReturnType<typeof startOnTables>>;

async function start() {
	gateway = await startOnTables(TABLES, SCHEMA);
}

const Answer = z.object({
	data: z.object({ rows: z.array(z.object({ id: z.number() })) }),
});

const Refusal = z.object({
	errors: z.tuple([z.object({ message: z.string() })]),
});

function idsIn(answer: unknown) {
	return Answer.parse(answer).data.rows.map(({ id }) => id);
}

// The ids of a source's rows that match a filter
async function idsOf(source: string, where: unknown) {
	const answer = await gateway.query(
		`query ($where: ${source}_bool_exp) {
			rows: ${source}(where: $where, order_by: [{ id: asc }]) { id }
		}`,
		{ variables: { where } },
	);
	return idsIn(answer);
}

await describe("a filter", options, async () => {
	before(start);
	after(() => gateway.stop());

	for (const [filter, ids] of MATCHES) {
		await test(`${filter} matches ${JSON.stringify(ids)}`, async () => {
			const answer = await gateway.query(
				`{ rows: trades(where: ${filter}, order_by: [{ id: asc }]) { id } }`,
			);
			assert.deepEqual(idsIn(answer), ids);
		});
	}

	await test("can be a variable, and a null one matches every row", async () => {
		assert.deepEqual(await idsOf("trades", { status: { _eq: "Booked" } }), [2]);
		assert.deepEqual(await idsOf("trades", null), [1, 2, 3, 4]);
	});

	await test("keeps every digit of a number that's sent as text", async () => {
		const int8 = { _eq: "9007199254740993" };
		assert.deepEqual(await idsOf("exact", { int8 }), [2]);
		const numeric = { _gt: "0.1234567890123456788" };
		assert.deepEqual(await idsOf("exact", { numeric }), [1]);
	});

	await test("can compare JSON that's a list, or only text", async () => {
		const list = { _eq: ["buy", null] };
		assert.deepEqual(await idsOf("exact", { jsonb: list }), [2]);
		const text = { _eq: "buy" };
		assert.deepEqual(await idsOf("exact", { jsonb: text }), [1]);
	});

	await test("is refused for a null in it, which would match nothing", async () => {
		const message =
			"A filter can't have a null in it. To find nulls, use '_is_null'";
		for (const query of [
			"{ trades(where: { symbol: { _eq: null } }) { id } }",
			"{ trades(where: { symbol: null }) { id } }",
			"{ trades(where: { _not: { _or: null } }) { id } }",
			"{ exact(where: { jsonb: { _eq: null } }) { id } }",
		]) {
			assert.partialDeepStrictEqual(await gateway.query(query), {
				errors: [{ message }],
			});
		}
	});

	await test("is refused when a part of it could be left out, which would match more rows", async () => {
		const message =
			"The filter's variable '$given' needs a type that ends in '!', or a default";
		for (const [type, source, filter] of [
			["String", "trades", "{ symbol: { _eq: $given } }"],
			["Int", "trades", "{ quantity: { _gt: 5, _lt: $given } }"],
			["trades_bool_exp", "trades", "{ _or: [{ _not: $given }] }"],
			["String", "exact", "{ jsonb: { _neq: { side: $given } } }"],
			["String", "exact", "{ jsonb: { _neq: { trade: { side: $given } } } }"],
			["String", "exact", "{ jsonb: { _neq: [$given] } }"],
		]) {
			const query = `query ($given: ${type}) { ${source}(where: ${filter}) { id } }`;
			assert.partialDeepStrictEqual(await gateway.query(query), {
				errors: [{ message }],
			});
		}
	});

	await test("is refused for a column with nothing to compare it with", async () => {
		const message = "The filter has nothing to compare 'symbol' with";
		assert.partialDeepStrictEqual(
			await gateway.query("{ trades(where: { symbol: {} }) { id } }"),
			{ errors: [{ message }] },
		);
	});

	await test("can be left out whole, or have a variable that always has a value", async () => {
		const answer = await gateway.query(
			`query ($filter: trades_bool_exp, $symbol: String = "AAPL", $id: Int!, $side: String!) {
				all: trades(where: $filter, order_by: [{ id: asc }]) { id }
				default: trades(where: { symbol: { _eq: $symbol } }) { id }
				given: trades(where: { id: { _eq: $id } }) { id }
				json: exact(where: { jsonb: { _eq: { side: $side } } }) { id }
			}`,
			{ variables: { id: 2, side: "buy" } },
		);
		assert.deepEqual(answer, {
			data: {
				all: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
				default: [{ id: 1 }],
				given: [{ id: 2 }],
				json: [{ id: 3 }],
			},
		});
	});

	await test("is refused for a value that doesn't fit, before the database is asked", async () => {
		for (const [query, message] of [
			["{ trades(where: { status: { _eq: Lost } }) { id } }", /"Lost"/],
			['{ trades(where: { status: { _like: "B%" } }) { id } }', /"_like"/],
			["{ trades(where: { id: { _nin: [1, null] } }) { id } }", /null/],
			["{ exact(where: { int8: { _eq: [5] } }) { id } }", /Expected one value/],
			["{ exact(where: { int8: { _eq: {} } }) { id } }", /Expected one value/],
			["{ exact(where: { numeric: { _lt: 1e999 } }) { id } }", /too large/],
		] as const) {
			const { errors } = Refusal.parse(await gateway.query(query));
			assert.match(errors[0].message, message);
		}
	});
});
