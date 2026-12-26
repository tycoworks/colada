import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loadSources } from "../src/config/sources.ts";
import type { Source } from "../src/config/types.ts";

const directory = mkdtempSync(join(tmpdir(), "schema-"));
const path = join(directory, "schema.yaml");

function loadYaml(yaml: string) {
	writeFileSync(path, yaml);
	return loadSources(path);
}

// JSON is YAML too
function load(file: object) {
	return loadYaml(JSON.stringify(file));
}

function sourceNamed(sources: Source[], name: string) {
	const source = sources.find((source) => source.name === name);
	assert(source, `No source named ${name}`);
	return source;
}

function namesOf(sources: Source[]) {
	return sources.map(({ name }) => name);
}

const positions = {
	primary_key: "id",
	columns: { id: "int4", symbol: "text" },
};
const trades = {
	primary_key: "id",
	columns: { id: "int4", position_id: "int4" },
	foreign_keys: { position_id: "positions" },
};
const sources = { positions, trades };
const serve = ["query", "subscription"];
const api = {
	positions: { source: "positions", serve },
	trades: { source: "trades", serve },
};

await test("a file gives each name its view, key, columns, and relationships", () => {
	const loaded = loadYaml(`
enums:
  trade_status: [Pending, Booked, Rejected]

sources:
  positions:
    primary_key: instrument_id
    columns:
      instrument_id: int4
      net_position: int8
  trades:
    primary_key: id
    columns:
      id: text
      instrument_id: int4
      status: trade_status
    foreign_keys:
      instrument_id: positions

api:
  positions:
    source: positions
    serve: [query, subscription]
  open_trades:
    source: trades
    serve: [subscription]
    columns:
      id: tradeId
`);
	const loadedPositions = sourceNamed(loaded, "positions");
	const loadedTrades = sourceNamed(loaded, "open_trades");
	assert.deepEqual(namesOf(loaded), ["positions", "open_trades"]);

	const instrument = {
		name: "instrument_id",
		from: "instrument_id",
		type: "int4",
		enum: undefined,
	};
	const id = {
		name: "tradeId",
		from: "id",
		type: "text",
		enum: undefined,
	};
	assert.equal(loadedTrades.name, "open_trades");
	assert.equal(loadedTrades.view, "trades");
	assert.deepEqual(loadedTrades.serve, ["subscription"]);
	assert.deepEqual(loadedTrades.key, id);
	assert.deepEqual(
		[...loadedTrades.columns],
		[
			["tradeId", id],
			["instrument_id", instrument],
			[
				"status",
				{
					name: "status",
					from: "status",
					type: "text",
					enum: {
						name: "trade_status",
						values: ["Pending", "Booked", "Rejected"],
					},
				},
			],
		],
	);

	const matching = {
		column: "instrument_id",
		relatedColumn: "instrument_id",
	};
	assert.deepEqual(
		[...loadedTrades.relationships],
		[["positions", { source: loadedPositions, ...matching, many: false }]],
	);
	assert.deepEqual(
		[...loadedPositions.relationships],
		[["open_trades", { source: loadedTrades, ...matching, many: true }]],
	);
});

await test("only the views api names are served or related", () => {
	const loaded = load({ sources, api: { positions: api.positions } });
	assert.deepEqual(namesOf(loaded), ["positions"]);
	assert.equal(sourceNamed(loaded, "positions").relationships.size, 0);
});

await test("a view with two names is related under each, and renamed under one", () => {
	const loaded = load({
		sources,
		api: {
			...api,
			my_positions: {
				source: "positions",
				serve,
				columns: { id: "positionId" },
			},
		},
	});
	const relationships = (name: string) => [
		...sourceNamed(loaded, name).relationships.keys(),
	];
	const columns = (name: string) => [
		...sourceNamed(loaded, name).columns.keys(),
	];
	assert.deepEqual(relationships("trades"), ["positions", "my_positions"]);
	assert.deepEqual(relationships("my_positions"), ["trades"]);
	assert.deepEqual(columns("positions"), ["id", "symbol"]);
	assert.deepEqual(columns("my_positions"), ["positionId", "symbol"]);
	// The join stays on the view's own columns
	const related = sourceNamed(loaded, "trades").relationships;
	assert.equal(related.get("my_positions")?.relatedColumn, "id");
});

await test("a key with nothing after it is empty", () => {
	const loaded = loadYaml(`
enums:
sources:
  positions:
    primary_key: id
    columns: { id: int4 }
    foreign_keys:
api:
  positions:
    source: positions
    serve: [query]
    columns:
`);
	assert.equal(sourceNamed(loaded, "positions").columns.size, 1);
});

// Each mistake in a file, and what the error says about it
const mistakes: [string, object, string][] = [
	["no sources", { api }, "at sources"],
	["no api", { sources }, "at api"],
	["an api with no names", { sources, api: {} }, "Expected at least one name"],
	[
		"a misspelled key",
		{ sources: { ...sources, trades: { ...trades, foreign_key: {} } }, api },
		'Unrecognized key: "foreign_key"',
	],
	[
		"a view with no primary key",
		{ sources: { positions: { columns: positions.columns } }, api },
		"at sources.positions.primary_key",
	],
	[
		"a name with no source",
		{ sources, api: { positions: { serve } } },
		"at api.positions.source",
	],
	[
		"a name that doesn't say how it's served",
		{ sources, api: { positions: { source: "positions" } } },
		"at api.positions.serve",
	],
	[
		"a name that's served no way at all",
		{ sources, api: { positions: { source: "positions", serve: [] } } },
		"at api.positions.serve",
	],
	[
		"a way to serve that doesn't exist",
		{ sources, api: { p: { source: "positions", serve: ["mutation"] } } },
		'expected one of "query"|"subscription"',
	],
	[
		"an empty new name",
		{
			sources,
			api: { p: { source: "positions", serve, columns: { id: "" } } },
		},
		"at api.p.columns.id",
	],
	[
		"an enum with no values",
		{ enums: { side: [] }, sources, api },
		"at enums.side",
	],
	[
		"a primary key that isn't a column",
		{ sources: { positions: { ...positions, primary_key: "key" } }, api },
		"Source 'positions' has unknown column 'key' as its primary key",
	],
	[
		// The name in Postgres's catalog is int4
		"a type that isn't served",
		{ sources: { p: { primary_key: "id", columns: { id: "integer" } } }, api },
		"Column 'id' of source 'p' has unknown type 'integer'. It can be one of the file's enums, or int2, int4,",
	],
	[
		"a foreign key on an unknown column, even in a view api doesn't name",
		{
			sources: { positions, trades: { ...trades, foreign_keys: { a: "b" } } },
			api: { positions: api.positions },
		},
		"Source 'trades' has a foreign key on unknown column 'a'",
	],
	[
		"a foreign key to an unknown source",
		{ sources: { trades }, api: { trades: api.trades } },
		"Source 'trades' has a foreign key to unknown source 'positions'",
	],
	[
		"a name that reads an unknown source",
		{ sources, api: { p: { source: "position", serve } } },
		"API name 'p' reads unknown source 'position'",
	],
	[
		"a new name for an unknown column",
		{
			sources,
			api: { p: { source: "positions", serve, columns: { a: "b" } } },
		},
		"API name 'p' renames unknown column 'a' of source 'positions'",
	],
	[
		"two columns with one name",
		{
			sources,
			api: { p: { source: "positions", serve, columns: { id: "symbol" } } },
		},
		"API name 'p' has two columns named 'symbol', from 'id' and 'symbol'",
	],
	[
		"an API name that GraphQL doesn't allow",
		{ sources, api: { "my-trades": api.trades } },
		"API name 'my-trades' isn't allowed. A GraphQL name has only letters,",
	],
	[
		"a column that needs a new name for GraphQL",
		{
			sources: {
				p: { primary_key: "id", columns: { id: "int4", "a.b": "text" } },
			},
			api: { p: { source: "p", serve } },
		},
		"API name 'p' needs a new name for column 'a.b'",
	],
	[
		"an enum value that GraphQL doesn't allow",
		{
			enums: { status: ["In progress"] },
			sources: { p: { primary_key: "id", columns: { id: "status" } } },
			api: { p: { source: "p", serve } },
		},
		"Enum 'status' can't have the value 'In progress'",
	],
	[
		"two foreign keys between the same sources",
		{
			sources: {
				positions,
				trades: {
					...trades,
					foreign_keys: { id: "positions", position_id: "positions" },
				},
			},
			api,
		},
		"Source 'trades' has two relationships named 'positions'",
	],
	[
		"a foreign key from a source to itself",
		{
			sources: {
				positions: { ...positions, foreign_keys: { id: "positions" } },
			},
			api: { positions: api.positions },
		},
		"Source 'positions' has two relationships named 'positions'",
	],
];

for (const [mistake, file, message] of mistakes) {
	await test(`a file is refused for ${mistake}`, () => {
		assert.throws(
			() => load(file),
			(error: Error) => {
				assert(error.message.includes(message), error.message);
				return true;
			},
		);
	});
}

await test("every problem with the file's shape is listed at once, with the file's path", () => {
	assert.throws(() => load({ sources: { positions: {} }, api: {} }), {
		message: `${path} isn't valid
✖ Expected at least one name
  → at api
✖ Invalid input: expected string, received undefined
  → at sources.positions.primary_key
✖ Invalid input: expected record, received undefined
  → at sources.positions.columns`,
	});
});

await test("a missing file, and one that isn't YAML, are errors that name it", () => {
	assert.throws(() => loadSources("missing.yaml"), /missing\.yaml/);
	assert.throws(
		() => loadYaml("sources: ["),
		/schema\.yaml isn't YAML\n.* at line 1/,
	);
});

rmSync(directory, { recursive: true });
