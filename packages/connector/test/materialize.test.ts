// Runs the connector on views of its own in Materialize. The tests of byTimestamp need no database.
import { fromJson, type JsonValue } from "@bufbuild/protobuf";
import { ValueSchema } from "@bufbuild/protobuf/wkt";
import { Code, type CallOptions } from "@connectrpc/connect";
import getPort from "get-port";
import assert from "node:assert/strict";
import { once } from "node:events";
import { connect, createServer, type Socket } from "node:net";
import { after, before, describe, test, type TestContext } from "node:test";
import {
	byTimestamp,
	materialize,
	type Fetched,
	type SubscribeRow,
} from "../src/platforms/materialize.ts";
import type { Row } from "../src/database/types.ts";
import { start, updateOf, valuesOf } from "./connector.ts";
import { createDatabase, login, options } from "./database.ts";

// Few enough that a connection which isn't given back is soon missed
const MAX_QUERIES = 2;
const MAX_SUBSCRIPTIONS = 2;
const limits = {
	maxQueries: MAX_QUERIES,
	maxSubscriptions: MAX_SUBSCRIPTIONS,
	connectionTimeoutMs: 2_000,
};

const VIEWS = [
	"create table positions (id int, symbol text, quantity int)",
	"insert into positions values (1, 'AAPL', 100), (2, 'MSFT', 50)",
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
	"create table idle (id int)",
	"create table trades (id int)",
	"insert into trades values (1)",
	"create table twins (id int)",
	"insert into twins values (0)",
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

// No other test subscribes to this table, so Materialize's own list of subscriptions says how many of these are open
const IDLE = { sql: "select id from idle", key: ["id"] };
const OPEN = `
	select count(*)::int4 from mz_internal.mz_subscriptions
	join mz_catalog.mz_objects on mz_objects.id = any(referenced_object_ids)
	join mz_catalog.mz_schemas on mz_schemas.id = mz_objects.schema_id
	join mz_catalog.mz_databases on mz_databases.id = mz_schemas.database_id
	where mz_objects.name = 'idle' and mz_databases.name = current_database()`;

// Only the changes to a table
const CHANGES = {
	sql: "select id from trades",
	key: ["id"],
	snapshot: false,
};

// What Materialize sends for a subscription to an id, a symbol, and a quantity
const fields = [
	{ name: "mz_timestamp" },
	{ name: "mz_progressed" },
	{ name: "mz_diff" },
	{ name: "id" },
	{ name: "symbol" },
	{ name: "quantity" },
];

// For a test that follows a subscription, which waits for ever if something it expects never comes
const FOLLOW = { timeout: 15_000 };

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

	await test("sends a query's rows, and their values, in order", async () => {
		const sql =
			"select symbol, id, array[1] as numbers from positions order by id desc";
		assert.deepEqual(await query(sql), [
			["MSFT", 2, "{1}"],
			["AAPL", 1, "{1}"],
		]);
	});

	await test("sends an empty query when no rows match", async () => {
		assert.deepEqual(await query("select id from positions where id = 0"), []);
	});

	await test("sends each type as a JSON value, in a query and in a subscription", async () => {
		const sql = "select 1 as id, every_type.* from every_type";
		const rows = [[1, ...Object.values(EVERY_VALUE)]];
		assert.deepEqual(await query(sql), rows);
		assert.deepEqual(await subscribe(sql), rows);
	});

	await test("passes on each kind of parameter", async () => {
		const params = ["O'Hare", 0.25, true, null, { a: [1] }];
		const sql = "select $1::text, $2::float8, $3::bool, $4::text, $5::jsonb";
		assert.deepEqual(await query(sql, params), [params]);
	});

	await test("says why the database refused, and gives the connection back", async () => {
		const refused = {
			code: Code.FailedPrecondition,
			rawMessage: "unknown catalog item 'missing'",
		};
		const missing = "select id from missing";
		for (let i = 0; i <= MAX_QUERIES; i += 1) {
			await assert.rejects(query(missing), refused);
			await assert.rejects(subscribe(missing), refused);
		}
		await stillWorks();
	});

	await test("refuses two statements in one call", async () => {
		await assert.rejects(query("select 1; select 2"), {
			code: Code.FailedPrecondition,
		});
		await assert.rejects(subscribe("select 1 as id; select 2 as id"), {
			code: Code.FailedPrecondition,
			rawMessage: /found semicolon/,
		});
		await stillWorks();
	});

	await test("ends a query at its caller's deadline", async () => {
		await assert.rejects(query("select id from slow", [], { timeoutMs: 100 }), {
			code: Code.DeadlineExceeded,
		});
		await stillWorks();
	});

	await test("doesn't run a query whose caller left while it was waiting for a connection", async () => {
		// Takes every connection, or waits for one, until its callers leave
		const leaveAfter = (timeoutMs: number) =>
			Promise.all(
				Array.from({ length: MAX_QUERIES }, () =>
					assert.rejects(query("select id from slow", [], { timeoutMs }), {
						code: Code.DeadlineExceeded,
					}),
				),
			);
		const running = leaveAfter(500);
		await leaveAfter(100);
		await running;
		// The ones that waited would have every connection now
		await query("select 1", [], { timeoutMs: 500 });
	});

	await test("is still ready when every query is in use", async () => {
		const slow = Array.from({ length: MAX_QUERIES }, () =>
			query("select id from slow", [], { timeoutMs: 2000 }),
		);
		assert.equal(await Promise.race([connector.isReady(), ...slow]), true);
		await Promise.allSettled(slow);
	});

	await test("sends a subscription's rows, then each change as it happens", async () => {
		const received = [];
		const changes = [
			"update positions set quantity = 60 where id = 2",
			"delete from positions where id = 2",
		];
		const request = {
			sql: "select quantity, id from positions where id < $1",
			params: toParams([3]),
			// The key can be any column
			key: ["id"],
		};
		for await (const message of connector.client.subscribe(request)) {
			received.push({
				inserts: message.inserts.map(valuesOf).sort(),
				updates: message.updates.map(updateOf),
				deletes: message.deletes.map(valuesOf),
			});
			const change = changes.shift();
			if (change === undefined) {
				break;
			}
			await database.run(change);
		}
		const none = { inserts: [], updates: [], deletes: [] };
		assert.deepEqual(received, [
			{
				...none,
				inserts: [
					[100, 1],
					[50, 2],
				],
			},
			{ ...none, updates: [{ row: [60, 2], oldRow: [50, 2] }] },
			{ ...none, deletes: [[60, 2]] },
		]);
	});

	await test("sends only the changes to a subscription that leaves out its rows", async () => {
		const received = [];
		for await (const { inserts } of connector.client.subscribe(CHANGES)) {
			received.push(inserts);
			if (received.length === 2) {
				break;
			}
			await database.run("insert into trades values (2)");
		}
		assert.deepEqual(received, [[], ["[2]"]]);
	});

	await test("starts a subscription from an earlier time, with only the changes since", async (t) => {
		const { timestamp, stop } = await database.keepChanges("trades");
		t.after(stop);
		await database.run("insert into trades values (3)");
		await database.run("insert into trades values (4)");
		const received = [];
		const request = { ...CHANGES, snapshot: true, from: timestamp };
		for await (const message of connector.client.subscribe(request)) {
			received.push(message);
			if (received.length === 3) {
				break;
			}
		}
		assert.equal(received[0].timestamp, timestamp);
		assert.deepEqual(
			received.map(({ inserts }) => inserts),
			[[], ["[3]"], ["[4]"]],
		);
	});

	await test("refuses a subscription from an earlier time whose key isn't unique, rather than starting it again", async (t) => {
		const { timestamp, stop } = await database.keepChanges("twins");
		t.after(stop);
		await database.run("insert into twins values (1), (1)");
		const request = {
			sql: "select id from twins",
			key: ["id"],
			snapshot: false,
			from: timestamp,
		};
		await assert.rejects(
			async () => {
				for await (const message of connector.client.subscribe(request)) {
					assert.equal(message.restarted, false);
				}
			},
			{
				code: Code.FailedPrecondition,
				rawMessage: "The key (id) isn't unique",
			},
		);
	});

	await test("starts a subscription again from now, and says so, when the database's history doesn't go back far enough", async () => {
		const rows = await query("select id from trades order by id");
		const withRows = await firstOf({ ...CHANGES, snapshot: true, from: 1n });
		assert.equal(withRows.restarted, true);
		assert.deepEqual(
			withRows.inserts.toSorted(),
			rows.map((row) => JSON.stringify(row)),
		);
		const withoutRows = await firstOf({ ...CHANGES, from: 1n });
		assert.equal(withoutRows.restarted, true);
		assert.deepEqual(withoutRows.inserts, []);
	});

	await test(
		"sends heartbeats to a quiet subscription, and to one that started again",
		FOLLOW,
		async () => {
			const quiet = { ...CHANGES, heartbeatMs: 500 };
			for (const request of [quiet, { ...quiet, from: 1n }]) {
				const received = [];
				for await (const message of connector.client.subscribe(request)) {
					received.push(message);
					if (received.length === 3) {
						break;
					}
				}
				const [first, second, third] = received;
				assert.equal(first.restarted, "from" in request);
				assert.ok(first.timestamp < second.timestamp);
				assert.ok(second.timestamp < third.timestamp);
				assert.deepEqual(
					received.map(({ inserts }) => inserts),
					[[], [], []],
				);
			}
		},
	);

	await test("ends a subscription whose rows can never change, with more of them than one fetch gives", async () => {
		const messages = await Array.fromAsync(
			connector.client.subscribe({ sql: "select n from numbers", key: ["n"] }),
		);
		assert.deepEqual(
			messages.map(({ inserts }) => inserts.length),
			[2500],
		);
	});

	await test("takes a subscription whose SQL ends in a comment", async () => {
		const sql = "select id from repeated where n = 1 -- the only row";
		assert.deepEqual(await subscribe(sql), [[1]]);
	});

	await test("refuses a subscription whose key isn't unique", async () => {
		await assert.rejects(subscribe("select id, n from repeated"), {
			code: Code.FailedPrecondition,
			rawMessage: "The key (id) isn't unique",
		});
		await stillWorks();
	});

	await test("ends a subscription in Materialize when its caller leaves, even when no row is changing", async (t) => {
		const leave = await openIdle();
		await untilOpen(t, 1);
		await leave();
		await untilOpen(t, 0);
	});

	await test("fails a subscription over the limit at once, and still runs queries", async (t) => {
		const open = [];
		for (let i = 0; i < MAX_SUBSCRIPTIONS; i += 1) {
			open.push(await openIdle());
		}
		await assert.rejects(subscribe("select n as id from numbers"), {
			code: Code.ResourceExhausted,
			rawMessage: "All 2 subscriptions are in use",
		});
		await stillWorks();

		await Promise.all(open.map((leave) => leave()));
		await untilOpen(t, 0);
		assert.deepEqual(await subscribe("select 1 as id"), [[1]]);
	});

	await test("says a subscription that loses its database is unavailable, and isn't ready until it's back", async (t) => {
		// Stands between the connector and Materialize, so the connection can be cut
		const sockets: Socket[] = [];
		const port = await getPort();
		const proxy = createServer((socket) => {
			const upstream = connect(login.port, login.host);
			sockets.push(socket, upstream);
			socket.pipe(upstream).pipe(socket);
		}).listen(port);
		const disconnect = () => {
			proxy.close();
			sockets.forEach((socket) => socket.destroy());
		};
		t.after(disconnect);
		await once(proxy, "listening");
		const cut = await startOn("127.0.0.1", port);
		t.after(cut.stop);
		assert.equal(await cut.isReady(), true);
		await assert.rejects(
			async () => {
				for await (const { inserts } of cut.client.subscribe(IDLE)) {
					assert.deepEqual(inserts, []);
					disconnect();
				}
			},
			{ code: Code.Unavailable, rawMessage: "The database is unavailable" },
		);
		assert.equal(await cut.isReady(), false);

		await once(proxy.listen(port), "listening");
		assert.equal(await cut.isReady(), true);
	});
});

await test("a database that can't be reached is unavailable, and its connector is alive but not ready", async (t) => {
	const down = await start(
		materialize({
			...login,
			name: "none",
			host: "localhost",
			port: 1,
			...limits,
		}),
	);
	t.after(down.stop);
	const unavailable = {
		code: Code.Unavailable,
		rawMessage: "The database is unavailable",
	};
	// Once more than the limit, to see that a connection which fails gives its place back
	for (let i = 0; i <= MAX_SUBSCRIPTIONS; i += 1) {
		await assert.rejects(Array.fromAsync(down.client.query(IDLE)), unavailable);
		await assert.rejects(
			Array.fromAsync(down.client.subscribe(IDLE)),
			unavailable,
		);
		assert.equal(await down.isReady(), false);
	}
	assert.equal(await down.isAlive(), true);
});

await test("a timestamp has the rows added and the rows removed, in either order", async () => {
	const timestamps = await timestampsOf([
		[
			progress(1),
			removed(2, 1, "AAPL", 100),
			added(2, 1, "AAPL", 150),
			added(3, 2, "MSFT", 60),
			removed(3, 2, "MSFT", 50),
			progress(4),
		],
	]);
	const columns = ["id", "symbol", "quantity"];
	assert.deepEqual(timestamps, [
		{ timestamp: 1n, columns, added: [], removed: [] },
		{
			timestamp: 2n,
			columns,
			added: [[1, "AAPL", 150]],
			removed: [[1, "AAPL", 100]],
		},
		{
			timestamp: 3n,
			columns,
			added: [[2, "MSFT", 60]],
			removed: [[2, "MSFT", 50]],
		},
		{ timestamp: 4n, columns, added: [], removed: [] },
	]);
});

await test("a timestamp waits until it's complete", async () => {
	let complete = false;
	async function* fetches(): AsyncGenerator<Fetched> {
		yield { fields, rows: [progress(1), added(1, 1, "AAPL", 100)] };
		// Progress that has only reached the timestamp doesn't complete it
		yield { fields, rows: [progress(1)] };
		yield { fields, rows: [added(1, 2, "MSFT", 50)] };
		complete = true;
		yield await Promise.resolve({ fields, rows: [progress(2)] });
	}
	const rows = [];
	for await (const { added } of byTimestamp(fetches())) {
		assert.ok(complete);
		rows.push(added.length);
	}
	assert.deepEqual(rows, [2, 0]);
});

await test("progress with no changes is a timestamp with no rows", async () => {
	const timestamps = await timestampsOf([
		[progress(1), progress(2)],
		[progress(3)],
		[progress(4)],
	]);
	assert.deepEqual(
		timestamps.map(({ timestamp, added, removed }) => [
			timestamp,
			added.length + removed.length,
		]),
		[
			[1n, 0],
			[2n, 0],
			[3n, 0],
			[4n, 0],
		],
	);
});

await test("a subscription that ends gives the rows it still holds", async () => {
	const [last] = await timestampsOf([[progress(1), added(1, 1, "AAPL", 100)]]);
	assert.deepEqual(last.added, [[1, "AAPL", 100]]);
});

await test("a row with several copies comes twice, however many there are", async () => {
	const came = [1, "AAPL", 100];
	const went = [2, "MSFT", 50];
	const [timestamp] = await timestampsOf([
		[
			["2", false, "2", ...came],
			["2", false, "-1000000000", ...went],
		],
	]);
	assert.deepEqual(timestamp.added, [came, came]);
	assert.deepEqual(timestamp.removed, [went, went]);
});

function added(timestamp: number, ...values: Row): SubscribeRow {
	return [String(timestamp), false, "1", ...values];
}

function removed(timestamp: number, ...values: Row): SubscribeRow {
	return [String(timestamp), false, "-1", ...values];
}

function progress(timestamp: number): SubscribeRow {
	return [String(timestamp), true, null, null, null, null];
}

// The timestamps that come of some fetches, one list of rows for each
function timestampsOf(fetches: SubscribeRow[][]) {
	return Array.fromAsync(byTimestamp(fetched(fetches)));
}

async function* fetched(fetches: SubscribeRow[][]): AsyncGenerator<Fetched> {
	for (const rows of fetches) {
		yield await Promise.resolve({ fields, rows });
	}
}

function startOn(host: string, port: number) {
	const { user, password } = login;
	const { name } = database;
	return start(materialize({ host, port, user, password, name, ...limits }));
}

function toParams(params: JsonValue[]) {
	return params.map((param) => fromJson(ValueSchema, param));
}

// A query's rows, as plain values
async function query(
	sql: string,
	params: JsonValue[] = [],
	callOptions: CallOptions = {},
) {
	const request = { sql, params: toParams(params) };
	const responses = await Array.fromAsync(
		connector.client.query(request, callOptions),
	);
	return responses.flatMap(({ rows }) => rows.map(valuesOf));
}

// The rows a subscription starts with, for one that ends by itself. Its key is id.
async function subscribe(sql: string) {
	const messages = await Array.fromAsync(
		connector.client.subscribe({ sql, key: ["id"] }),
	);
	return messages.flatMap(({ inserts }) => inserts.map(valuesOf));
}

// A subscription's first message, for one that stays open
async function firstOf(request: typeof CHANGES & { from: bigint }) {
	for await (const message of connector.client.subscribe(request)) {
		return message;
	}
	throw new Error("The subscription sent nothing");
}

async function stillWorks() {
	assert.deepEqual(await query("select 1"), [[1]]);
}

// Opens a subscription that stays open, and returns the function that leaves it
async function openIdle() {
	const call = new AbortController();
	const responses = connector.client.subscribe(IDLE, { signal: call.signal });
	const messages = responses[Symbol.asyncIterator]();
	await messages.next();
	return async () => {
		const next = messages.next();
		call.abort();
		await assert.rejects(next, { code: Code.Canceled });
	};
}

function untilOpen(t: TestContext, count: number) {
	return t.waitFor(
		async () => {
			assert.deepEqual(await database.run(OPEN), [[count]]);
		},
		{ interval: 100, timeout: 10_000 },
	);
}
