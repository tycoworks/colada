// Queries, through a gateway and a connector to Materialize
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { Client } from "pg";
import { z } from "zod";
import { freePort, startGateway, startService } from "./gateway.ts";

const {
	DATABASE_HOST = "",
	DATABASE_PORT = "",
	DATABASE_USER = "",
	DATABASE_PASSWORD = "",
	DATABASE_NAME = "",
} = process.env;
const options = {
	skip: DATABASE_HOST === "" && "DATABASE_HOST isn't set",
	timeout: 20_000,
};

// The tests' tables go in a database of their own, which goes when they end
const TEST_DATABASE = `gateway_test_${String(process.pid)}`;

const TABLES = [
	`create table trades (id int, symbol text, "position.id" bigint, status text)`,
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
      position.id: int8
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
    columns:
      position.id: positionId
  swapped:
    source: trades
    serve: [query]
    columns:
      id: symbol
      symbol: id
      position.id: positionId
  every_type:
    source: every_type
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

const connection = {
	host: DATABASE_HOST,
	port: Number(DATABASE_PORT),
	user: DATABASE_USER,
	password: DATABASE_PASSWORD,
};

// Runs SQL on a database, apart from the gateway
async function run(database: string, statements: string[]) {
	const client = new Client({ ...connection, database });
	await client.connect();
	for (const statement of statements) {
		await client.query(statement);
	}
	await client.end();
}

// The gateway's log, and what it answers to a query
let log: unknown[];
let query: (query: string) => Promise<unknown>;
let stop: () => Promise<void>;

async function start() {
	await run(DATABASE_NAME, [`create database ${TEST_DATABASE}`]);
	await run(TEST_DATABASE, TABLES);
	const port = String(await freePort());
	const connector = await startService("../connector/src/main.ts", {
		CONNECTOR_PORT: port,
		DATABASE_HOST,
		DATABASE_PORT,
		DATABASE_USER,
		DATABASE_PASSWORD,
		DATABASE_NAME: TEST_DATABASE,
		DATABASE_MAX_QUERIES: "4",
		DATABASE_MAX_SUBSCRIPTIONS: "4",
		DATABASE_CONNECTION_TIMEOUT_MS: "5000",
	});
	const gateway = await startGateway(SCHEMA, `http://localhost:${port}`);
	({ log, query } = gateway);
	stop = async () => {
		await gateway.stop();
		await connector.stop();
		await run(DATABASE_NAME, [`drop database ${TEST_DATABASE}`]);
	};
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

	await test("gives each source's rows, with columns by the names callers use", async () => {
		const request = `{
			trades { id symbol positionId status }
			swapped { id symbol }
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
			swapped: new Set([
				{ id: "AAPL", symbol: 1 },
				{ id: null, symbol: 2 },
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
		const request = `{
			every_type {
				int2 int8 float4 float8 numeric varchar bpchar bool uuid timestamp timestamptz date time interval
				jsonb bytea
			}
		}`;
		assert.deepEqual(await rowsOf(request), {
			every_type: new Set([
				{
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
				},
			]),
		});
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

	await test("can give a lot of rows", async () => {
		const { many } = await rowsOf("{ many { id } }");
		assert.equal(many.size, 200_000);
	});

	await test("that fails tells the log why, and not the client", async () => {
		assert.partialDeepStrictEqual(await query("{ missing { id } }"), {
			data: null,
			errors: [{ message: "Unexpected error.", path: ["missing"] }],
		});
		assert.partialDeepStrictEqual(log, [
			{ msg: "[invalid_argument] unknown catalog item 'missing'" },
		]);
	});

	await test("is refused for a name that only serves subscriptions", async () => {
		assert.partialDeepStrictEqual(await query("{ live { id } }"), {
			errors: [{ message: 'Cannot query field "live" on type "Query".' }],
		});
	});
});
