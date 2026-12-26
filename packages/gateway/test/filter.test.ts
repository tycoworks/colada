// Filters, through a gateway and a connector to Materialize
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { z } from "zod";
import { options, startOnTables } from "./database.ts";

// The statuses aren't in the order of the alphabet
const TABLES = [
	"create table trades (id int, symbol text, quantity int, status text)",
	`insert into trades values
		(1, 'AAPL', 100, 'Submitted'), (2, 'amzn', 5, 'Booked'), (3, 'MSFT', 50, 'Cancelled'),
		(4, null, null, null)`,
	"create table exact (id int, int8 int8, numeric numeric, jsonb jsonb)",
	`insert into exact values
		(1, 9007199254740992, 0.1234567890123456789, '"buy"'),
		(2, 9007199254740993, 0.1234567890123456788, '["buy", null]')`,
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
    columns:
      quantity: shares
  exact:
    source: exact
    serve: [query]
`;

// The trades that match each filter
const MATCHES = [
	["{}", [1, 2, 3, 4]],

	['{ symbol: { _eq: "AAPL" } }', [1]],
	['{ symbol: { _neq: "AAPL" } }', [2, 3]],
	["{ shares: { _gt: 50 } }", [1]],
	["{ shares: { _gte: 50 } }", [1, 3]],
	["{ shares: { _lt: 50 } }", [2]],
	["{ shares: { _lte: 50 } }", [2, 3]],
	["{ shares: { _in: [5, 100] } }", [1, 2]],
	["{ shares: { _nin: [5, 100] } }", [3]],
	["{ shares: { _in: [] } }", []],
	["{ shares: { _nin: [] } }", [1, 2, 3, 4]],
	["{ shares: { _is_null: true } }", [4]],
	["{ shares: { _is_null: false } }", [1, 2, 3]],

	['{ symbol: { _like: "A%" } }', [1]],
	['{ symbol: { _nlike: "A%" } }', [2, 3]],
	['{ symbol: { _ilike: "A%" } }', [1, 2]],
	['{ symbol: { _nilike: "A%" } }', [3]],
	['{ symbol: { _regex: "^A.*L$" } }', [1]],
	['{ symbol: { _nregex: "^A.*L$" } }', [2, 3]],
	['{ symbol: { _iregex: "^a" } }', [1, 2]],
	['{ symbol: { _niregex: "^a" } }', [3]],

	["{ status: { _eq: Booked } }", [2]],
	["{ status: { _in: [Booked, Cancelled] } }", [2, 3]],
	["{ status: { _gt: Submitted } }", [2, 3]],
	["{ status: { _lte: Booked } }", [1, 2]],
	["{ _not: { status: { _gt: Cancelled } } }", [1, 2, 3]],

	["{ shares: { _gt: 5, _lt: 100 } }", [3]],
	['{ shares: { _gt: 5 }, symbol: { _like: "A%" } }', [1]],
	["{ _and: [{ shares: { _gt: 5 } }, { shares: { _lt: 100 } }] }", [3]],
	["{ _or: [{ shares: { _eq: 5 } }, { status: { _is_null: true } }] }", [2, 4]],
	["{ id: { _gt: 1 }, _or: [{ id: { _eq: 1 } }, { id: { _eq: 2 } }] }", [2]],
	["{ _not: { shares: { _gt: 5, _lt: 100 } } }", [1, 2]],
	["{ _not: { _not: { shares: { _eq: 5 } } } }", [2]],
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
		const refused = {
			_eq: "{ symbol: { _eq: null } }",
			symbol: "{ symbol: null }",
			_or: "{ _not: { _or: null } }",
		};
		for (const [name, filter] of Object.entries(refused)) {
			assert.partialDeepStrictEqual(
				await gateway.query(`{ trades(where: ${filter}) { id } }`),
				{
					errors: [
						{
							message: `'${name}' can't be null. To find nulls, use '_is_null'`,
						},
					],
				},
			);
		}
	});

	await test("is refused for a value its enum doesn't have", async () => {
		assert.partialDeepStrictEqual(
			await gateway.query(
				"{ trades(where: { status: { _eq: Lost } }) { id } }",
			),
			{ errors: [{ extensions: { code: "GRAPHQL_VALIDATION_FAILED" } }] },
		);
	});
});
