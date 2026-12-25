import pg from "pg";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parserOf } from "../src/database/values.ts";

const { builtins } = pg.types;

// Each type, the text Postgres writes, and the value a caller gets
const cases: [string, number, string, unknown][] = [
	["true", builtins.BOOL, "t", true],
	["false", builtins.BOOL, "f", false],
	["an int4", builtins.INT4, "-42", -42],
	[
		"an int8, which stays text",
		builtins.INT8,
		"9007199254740993",
		"9007199254740993",
	],
	["a numeric, which stays text", builtins.NUMERIC, "199.170", "199.170"],
	["a float8", builtins.FLOAT8, "1e-7", 1e-7],
	["NaN, which stays text", builtins.FLOAT8, "NaN", "NaN"],
	["infinity, which stays text", builtins.FLOAT8, "-Infinity", "-Infinity"],
	["text that looks like a number", builtins.TEXT, "007", "007"],
	["json", builtins.JSON, '{"a": [1, null]}', { a: [1, null] }],
	["jsonb", builtins.JSONB, '"a"', "a"],
	[
		"a timestamp, in ISO 8601",
		builtins.TIMESTAMP,
		"2026-01-01 07:30:00.123456",
		"2026-01-01T07:30:00.123456",
	],
	[
		"a timestamptz, in ISO 8601",
		builtins.TIMESTAMPTZ,
		"2026-01-01 07:30:00+00",
		"2026-01-01T07:30:00+00:00",
	],
	[
		"an offset with minutes",
		builtins.TIMESTAMPTZ,
		"2026-01-01 07:30:00+05:30",
		"2026-01-01T07:30:00+05:30",
	],
	["a timestamp of infinity", builtins.TIMESTAMP, "infinity", "infinity"],
	["a date", builtins.DATE, "2026-01-01", "2026-01-01"],
	["an interval", builtins.INTERVAL, "1 day 02:00:00", "1 day 02:00:00"],
	["bytea", builtins.BYTEA, "\\x01ff", "\\x01ff"],
	["a type with no rule of its own", 1007, "{1,2}", "{1,2}"],
];

for (const [name, type, text, value] of cases) {
	await test(`reads ${name}`, () => {
		assert.deepEqual(parserOf(type)(text), value);
	});
}
