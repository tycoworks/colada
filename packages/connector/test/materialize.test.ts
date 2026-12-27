import { fromJson, type JsonValue } from "@bufbuild/protobuf";
import { ValueSchema } from "@bufbuild/protobuf/wkt";
import { Code, type CallOptions } from "@connectrpc/connect";
import getPort from "get-port";
import assert from "node:assert/strict";
import { once } from "node:events";
import { connect, createServer, type Socket } from "node:net";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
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
const MAX_QUERIES = 2;
const MAX_SUBSCRIPTIONS = 2;

const settings = {
	host: DATABASE_HOST,
	port: Number(DATABASE_PORT),
	user: DATABASE_USER,
	password: DATABASE_PASSWORD,
	name: DATABASE_NAME,
	maxQueries: MAX_QUERIES,
	maxSubscriptions: MAX_SUBSCRIPTIONS,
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
	const received: unknown[][] = [];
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
		for (let i = 0; i <= MAX_QUERIES; i += 1) {
			await assert.rejects(query("select * from no_such_view"), {
				code: Code.FailedPrecondition,
				rawMessage: "unknown catalog item 'no_such_view'",
			});
		}
		assert.deepEqual(await query("select 1"), [[1]]);
	},
);

await test("a call can't hold two statements", options, async () => {
	await assert.rejects(query("select 1; select 2"), {
		code: Code.FailedPrecondition,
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

// Prices that change by the clock, so a subscription to them has changes without anything being written. A row
// is there from its start until its end, in Materialize's time. Reading a table keeps the subscription open,
// since Materialize sends everything at once when a statement reads none.
const PRICES = `
	select id, price
	from (values
		(1, 10, 0, $1::numeric),
		(1, 11, $1::numeric, 9999999999999),
		(2, 20, 0, $1::numeric + 1000)
	) as prices (id, price, starts, ends)
	cross join (select count(*) as tables from mz_catalog.mz_tables)
	where tables > 0
	and mz_now() >= starts::mz_timestamp and mz_now() < ends::mz_timestamp`;

await test(
	"a subscription sends its rows, then each change as it happens",
	options,
	async () => {
		const [[now]] = await query("select mz_now()::text");
		const change = Number(now) + 2000;
		const params = [fromJson(ValueSchema, String(change))];
		const received = [];
		for await (const message of client.subscribe({
			sql: PRICES,
			params,
			key: [0],
		})) {
			received.push({
				columns: message.columns.map(({ name }) => name),
				inserts: message.inserts.map(valuesOf).sort(),
				updates: message.updates.map(valuesOf),
				deletes: message.deletes.map(valuesOf),
			});
			if (received.length === 2) {
				assert.equal(message.timestamp, BigInt(change));
			}
			if (received.length === 3) {
				break;
			}
		}
		const none = { columns: [], inserts: [], updates: [], deletes: [] };
		assert.deepEqual(received, [
			{
				...none,
				columns: ["id", "price"],
				inserts: [
					[1, 10],
					[2, 20],
				],
			},
			{ ...none, updates: [[1, 11]] },
			{ ...none, deletes: [[2, 20]] },
		]);
	},
);

// The rows a subscription starts with, for one that ends by itself
async function subscribe(sql: string, key = [0]) {
	const received = [];
	for await (const { inserts } of client.subscribe({ sql, key })) {
		received.push(...inserts.map(valuesOf));
	}
	return received;
}

await test(
	"a subscription ends once its rows can never change",
	options,
	async () => {
		assert.deepEqual(await subscribe("select 1 as id, 'a' as name"), [
			[1, "a"],
		]);
	},
);

await test("a subscription's SQL can end in a comment", options, async () => {
	assert.deepEqual(await subscribe("select 1 -- the only row"), [[1]]);
});

await test(
	"more rows than one fetch gives are still one message",
	options,
	async () => {
		const sizes = [];
		const sql = "select n from generate_series(1, 2500) as n";
		for await (const { inserts } of client.subscribe({ sql, key: [0] })) {
			sizes.push(inserts.length);
		}
		assert.deepEqual(sizes, [2500]);
	},
);

await test(
	"bad SQL, or a bad key, fails its own subscription with the reason",
	options,
	async () => {
		const refused = (rawMessage: string | RegExp) => ({
			code: Code.FailedPrecondition,
			rawMessage,
		});
		await assert.rejects(
			subscribe("select * from no_such_view"),
			refused("unknown catalog item 'no_such_view'"),
		);
		await assert.rejects(
			subscribe("select 1; select 2"),
			refused(/found semicolon/),
		);
		await assert.rejects(
			subscribe("select 1 as id, n from generate_series(1, 2) as n"),
			refused("The key (id) isn't unique"),
		);
		assert.deepEqual(await subscribe("select 1"), [[1]]);
	},
);

// A subscription to no rows of a table, which stays open. Nothing else subscribes to this table, so Materialize's
// own list of subscriptions says how many of these are open.
const IDLE = "select id from mz_catalog.mz_secrets where id = 'none'";
const OPEN = `
	select count(*)::int4 from mz_internal.mz_subscriptions
	where (select id from mz_catalog.mz_objects where name = 'mz_secrets')
		= any(referenced_object_ids)`;

// Opens a subscription that stays open, and returns the function that leaves it
async function openIdle() {
	const call = new AbortController();
	const responses = client.subscribe(
		{ sql: IDLE, key: [0] },
		{ signal: call.signal },
	);
	const messages = responses[Symbol.asyncIterator]();
	await messages.next();
	return async () => {
		const next = messages.next();
		call.abort();
		await assert.rejects(next, { code: Code.Canceled });
	};
}

async function untilOpen(count: number) {
	while ((await query(OPEN))[0][0] !== count) {
		await setTimeout(100);
	}
}

await test(
	"a caller leaving ends its subscription in Materialize, even when no row is changing",
	options,
	async () => {
		const leave = await openIdle();
		await untilOpen(1);
		await leave();
		await untilOpen(0);
	},
);

await test(
	"a subscription over the limit fails at once, and queries still run",
	options,
	async () => {
		const open = [];
		for (let i = 0; i < MAX_SUBSCRIPTIONS; i += 1) {
			open.push(await openIdle());
		}
		await assert.rejects(subscribe("select 1"), {
			code: Code.ResourceExhausted,
			rawMessage: "All 2 subscriptions are in use",
		});
		assert.deepEqual(await query("select 1"), [[1]]);

		await Promise.all(open.map((leave) => leave()));
		await untilOpen(0);
		assert.deepEqual(await subscribe("select 1"), [[1]]);
	},
);

await test(
	"a subscription that loses its database is unavailable",
	options,
	async () => {
		// Stands between the connector and Materialize, so the connection can be cut
		const sockets: Socket[] = [];
		const port = await getPort();
		const proxy = createServer((socket) => {
			const database = connect(settings.port, settings.host);
			sockets.push(socket, database);
			socket.pipe(database).pipe(socket);
		}).listen(port);
		await once(proxy, "listening");
		const cut = await start(
			materialize({ ...settings, host: "127.0.0.1", port }),
		);
		await assert.rejects(
			async () => {
				for await (const { inserts } of cut.client.subscribe({
					sql: IDLE,
					key: [0],
				})) {
					assert.deepEqual(inserts, []);
					sockets.forEach((socket) => socket.destroy());
				}
			},
			{ code: Code.Unavailable, rawMessage: "The database is unavailable" },
		);
		cut.stop();
		proxy.close();
	},
);

await test("a database that can't be reached is unavailable", async () => {
	const down = await start(
		materialize({ ...settings, host: "localhost", port: 1 }),
	);
	const unavailable = {
		code: Code.Unavailable,
		rawMessage: "The database is unavailable",
	};
	const first = <T>(responses: AsyncIterable<T>) =>
		responses[Symbol.asyncIterator]().next();
	const sql = "select 1";
	// Once more than the limit, to see that a connection which fails gives its place back
	for (let i = 0; i <= MAX_SUBSCRIPTIONS; i += 1) {
		await assert.rejects(first(down.client.query({ sql })), unavailable);
		await assert.rejects(first(down.client.subscribe({ sql })), unavailable);
	}
	down.stop();
});

stop();
