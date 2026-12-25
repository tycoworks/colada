import { fromJson, type JsonValue } from "@bufbuild/protobuf";
import { ValueSchema } from "@bufbuild/protobuf/wkt";
import { Code, type CallOptions } from "@connectrpc/connect";
import assert from "node:assert/strict";
import { test } from "node:test";
import { materialize } from "../src/database/materialize.ts";
import { start, valuesOf } from "./connector.ts";

// These only read, and need no tables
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

// Few enough that a connection which isn't given back is soon missed
const MAX_CONNECTIONS = 2;

const settings = {
	host: DATABASE_HOST,
	port: Number(DATABASE_PORT),
	user: DATABASE_USER,
	password: DATABASE_PASSWORD,
	name: DATABASE_NAME,
	maxConnections: MAX_CONNECTIONS,
	connectionTimeoutMs: 2_000,
};

const { client, stop } = await start(materialize(settings));

// A query's rows, as plain values
async function query(
	sql: string,
	params: JsonValue[] = [],
	callOptions: CallOptions = {},
) {
	const request = {
		sql,
		params: params.map((param) => fromJson(ValueSchema, param)),
	};
	const received = [];
	for await (const { rows } of client.query(request, callOptions)) {
		received.push(...rows.map(valuesOf));
	}
	return received;
}

await test("a query sends its rows in order", options, async () => {
	const rows = await query(
		"select n, n * 10 from generate_series(1, 3) as n order by n desc",
	);
	assert.deepEqual(rows, [
		[3, 30],
		[2, 20],
		[1, 10],
	]);
});

await test("a query can select no rows", options, async () => {
	assert.deepEqual(await query("select 1 where false"), []);
});

await test("a query sends its columns' names and types", options, async () => {
	const sql = `select 1::int8 as id, 1.5::numeric as price, now() as at,
		array[1] as numbers where false`;
	const received = [];
	for await (const { columns } of client.query({ sql })) {
		received.push(...columns.map(({ name, type }) => [name, type]));
	}
	assert.deepEqual(received, [
		["id", "int8"],
		["price", "numeric"],
		["at", "timestamptz"],
		// An array has no name here, so it's Postgres's number for one of int4s
		["numbers", "1007"],
	]);
});

await test("each kind of parameter reaches the database", options, async () => {
	const params = ["O'Hare", 0.25, true, null, { a: [1] }];
	const rows = await query(
		"select $1::text, $2::float8, $3::bool, $4::text, $5::jsonb",
		params,
	);
	assert.deepEqual(rows, [params]);
});

await test("each type becomes a JSON value", options, async () => {
	const rows = await query(`select
		1::int2, 2::int4, 3::int8, 1.5::float4, 0.1::float8, 1.50::numeric,
		'NaN'::numeric, true, null::text,
		'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'::uuid,
		'2026-01-01 07:30:00.123456'::timestamp,
		'2026-01-01 07:30:00+00'::timestamptz,
		'2026-01-01'::date, '07:30:00'::time, '1 day'::interval,
		'{"a": [1]}'::jsonb, '\\x01'::bytea`);
	assert.deepEqual(rows, [
		[
			1,
			2,
			"3",
			1.5,
			0.1,
			"1.5",
			"NaN",
			true,
			null,
			"a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
			"2026-01-01T07:30:00.123456",
			"2026-01-01T07:30:00+00:00",
			"2026-01-01",
			"07:30:00",
			"1 day",
			{ a: [1] },
			"\\x01",
		],
	]);
});

await test("two columns can share a name", options, async () => {
	assert.deepEqual(await query("select 1 as id, 2 as id"), [[1, 2]]);
});

await test(
	"bad SQL fails its own call, with the database's reason",
	options,
	async () => {
		for (let i = 0; i <= MAX_CONNECTIONS; i += 1) {
			await assert.rejects(query("select * from no_such_view"), {
				code: Code.InvalidArgument,
				rawMessage: "unknown catalog item 'no_such_view'",
			});
		}
		assert.deepEqual(await query("select 1"), [[1]]);
	},
);

await test("a call can't hold two statements", options, async () => {
	await assert.rejects(query("select 1; select 2"), {
		code: Code.InvalidArgument,
	});
});

await test("a caller's deadline ends its query", options, async () => {
	// Takes over a second
	const slow = `select count(distinct a * b)
			from generate_series(1, 2000) a, generate_series(1, 2000) b`;
	await assert.rejects(query(slow, [], { timeoutMs: 100 }), {
		code: Code.DeadlineExceeded,
	});
	assert.deepEqual(await query("select 1"), [[1]]);
});

await test("a database that can't be reached is unavailable", async () => {
	const down = await start(
		materialize({ ...settings, host: "localhost", port: 1 }),
	);
	await assert.rejects(
		async () => {
			for await (const { rows } of down.client.query({ sql: "select 1" })) {
				assert.fail(`Got ${String(rows.length)} rows`);
			}
		},
		{ code: Code.Unavailable, rawMessage: "The database is unavailable" },
	);
	down.stop();
});

stop();
