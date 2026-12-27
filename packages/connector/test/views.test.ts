// Runs the connector on views of its own in Materialize
import type { MessageInitShape } from "@bufbuild/protobuf";
import { Code, type CallOptions } from "@connectrpc/connect";
import type { SelectionSchema } from "@tycoworks/colada-protocol";
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { materialize } from "../src/database/materialize.ts";
import { start, valuesOf } from "./connector.ts";
import { createDatabase, login, options } from "./database.ts";

type Selection = MessageInitShape<typeof SelectionSchema>;

// Few enough that a connection which isn't given back is soon missed
const MAX_QUERIES = 2;
const MAX_SUBSCRIPTIONS = 2;
const limits = {
	maxQueries: MAX_QUERIES,
	maxSubscriptions: MAX_SUBSCRIPTIONS,
	connectionTimeoutMs: 2_000,
};

const VIEWS = [
	`create table positions (
		id int, symbol text, quantity int, price float8, status text, details jsonb
	)`,
	`insert into positions values
		(1, 'AAPL', 100, 230, 'Open', '{"desk": "rates"}'), (2, 'MSFT', 50, 410, 'Closed', null)`,
	`create view every_type as select
		1::int2 as int2, 2::int4 as int4, 3::int8 as int8, 1.5::float4 as float4, 0.1::float8 as float8,
		1.50::numeric as "numeric", 'NaN'::numeric as not_a_number, true as bool, null::text as text,
		'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'::uuid as uuid,
		'2026-01-01 07:30:00.123456'::timestamp as "timestamp",
		'2026-01-01 07:30:00+00'::timestamptz as "timestamptz",
		'2026-01-01'::date as "date", '07:30:00'::time as "time", '1 day'::interval as "interval",
		'{"a": [1]}'::jsonb as jsonb, '\\x01'::bytea as bytea`,
	"create view numbers as select n from generate_series(1, 2500) as n",
	"create view repeated as select 1 as id, n from generate_series(1, 2) as n",
	// Takes over a second
	`create view slow as select count(distinct a * b) as id
		from generate_series(1, 2000) a, generate_series(1, 2000) b`,
];

// Each type's column, and the JSON value it becomes
const EVERY_VALUE = {
	int2: 1,
	int4: 2,
	int8: "3",
	float4: 1.5,
	float8: 0.1,
	numeric: "1.5",
	not_a_number: "NaN",
	bool: true,
	text: null,
	uuid: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
	timestamp: "2026-01-01T07:30:00.123456",
	timestamptz: "2026-01-01T07:30:00+00:00",
	date: "2026-01-01",
	time: "07:30:00",
	interval: "1 day",
	jsonb: { a: [1] },
	bytea: "\\x01",
};

let database: Awaited<ReturnType<typeof createDatabase>>;
let connector: Awaited<ReturnType<typeof start>>;

await describe("a connector to Materialize", options, async () => {
	before(async () => {
		database = await createDatabase(VIEWS);
		connector = await startOn(login.host, login.port);
	});
	after(async () => {
		connector.stop();
		await database.drop();
	});

	await test("sends a query's columns, and its rows in order", async () => {
		const received = [];
		const selection = {
			columns: ["symbol", "id"],
			where: { quantity: { _gt: 10 } },
			orderBy: [{ column: "id", direction: "desc" }],
			limit: 5,
		};
		const request = { from: "positions", selection };
		for await (const { columns, rows } of connector.client.query(request)) {
			received.push(
				columns.map(({ name, type }) => [name, type]),
				rows.map(valuesOf),
			);
		}
		assert.deepEqual(received, [
			[
				["symbol", "text"],
				["id", "int4"],
			],
			[
				["MSFT", 2],
				["AAPL", 1],
			],
		]);
	});

	await test("sends an empty query when no rows match", async () => {
		const where = { id: { _eq: 0 } };
		assert.deepEqual(await query("positions", { columns: ["id"], where }), []);
	});

	await test("sends each type as a JSON value", async () => {
		const columns = Object.keys(EVERY_VALUE);
		assert.deepEqual(await query("every_type", { columns }), [
			Object.values(EVERY_VALUE),
		]);
	});

	await test("sends a column twice when it's asked for twice", async () => {
		const columns = ["n", "n"];
		assert.deepEqual(await query("numbers", { columns, limit: 1 }), [[1, 1]]);
	});

	await test("says why the database refused, and gives the connection back", async () => {
		const refused = {
			code: Code.FailedPrecondition,
			rawMessage: "unknown catalog item 'missing'",
		};
		const missing = { columns: ["id"] };
		for (let i = 0; i <= MAX_QUERIES; i += 1) {
			await assert.rejects(query("missing", missing), refused);
			await assert.rejects(subscribe("missing", missing), refused);
		}
		await stillWorks();
	});

	await test("ends a query at its caller's deadline", async () => {
		await assert.rejects(
			query("slow", { columns: ["id"] }, { timeoutMs: 100 }),
			{ code: Code.DeadlineExceeded },
		);
		await stillWorks();
	});

	await test("sends a subscription's rows, then each change as it happens", async () => {
		const received = [];
		const timestamps = [];
		const changes = [
			"update positions set quantity = 60 where id = 2",
			"delete from positions where id = 2",
		];
		const request = {
			from: "positions",
			// The key can be anywhere in the selection
			selection: { columns: ["quantity", "id"] },
		};
		for await (const message of connector.client.subscribe(request)) {
			received.push({
				columns: message.columns.map(({ name }) => name),
				inserts: message.inserts.map(valuesOf).sort(),
				updates: message.updates.map(valuesOf),
				deletes: message.deletes.map(valuesOf),
			});
			timestamps.push(message.timestamp);
			const change = changes.shift();
			if (change === undefined) {
				break;
			}
			await database.run(change);
		}
		const none = { columns: [], inserts: [], updates: [], deletes: [] };
		assert.deepEqual(received, [
			{
				...none,
				columns: ["quantity", "id"],
				inserts: [
					[100, 1],
					[50, 2],
				],
			},
			{ ...none, updates: [[60, 2]] },
			{ ...none, deletes: [[60, 2]] },
		]);
		assert(timestamps[0] < timestamps[1] && timestamps[1] < timestamps[2]);
	});

	await test("refuses a subscription whose key isn't unique", async () => {
		await assert.rejects(subscribe("repeated", { columns: ["id", "n"] }), {
			code: Code.FailedPrecondition,
			rawMessage: "The key (id) isn't unique",
		});
		await stillWorks();
	});
});

function startOn(host: string, port: number) {
	const { user, password } = login;
	const { name } = database;
	return start(materialize({ host, port, user, password, name, ...limits }));
}

// A query's rows, as plain values
async function query(
	from: string,
	selection: Selection,
	callOptions: CallOptions = {},
) {
	const responses = await Array.fromAsync(
		connector.client.query({ from, selection }, callOptions),
	);
	return responses.flatMap(({ rows }) => rows.map(valuesOf));
}

// The rows a subscription starts with, for one that ends by itself
async function subscribe(from: string, selection: Selection) {
	const messages = await Array.fromAsync(
		connector.client.subscribe({ from, selection }),
	);
	return messages.flatMap(({ inserts }) => inserts.map(valuesOf));
}

async function stillWorks() {
	const rows = await query("numbers", { columns: ["n"], limit: 1 });
	assert.equal(rows.length, 1);
}
