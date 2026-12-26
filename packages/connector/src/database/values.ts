// Turns the text Postgres writes a value as into a JSON value, by the type of its column, and names the type
import type { JsonValue } from "@bufbuild/protobuf";
import pg from "pg";

export type Parser = (text: string) => JsonValue;

const { builtins } = pg.types;

// How Postgres writes true
export const TRUE = "t";

const PARSERS = new Map<number, Parser>([
	[builtins.BOOL, (text) => text === TRUE],
	[builtins.INT2, toNumber],
	[builtins.INT4, toNumber],
	[builtins.FLOAT4, toNumber],
	[builtins.FLOAT8, toNumber],
	[builtins.TIMESTAMP, toIsoTimestamp],
	[builtins.TIMESTAMPTZ, toIsoTimestamp],
	[builtins.JSON, JSON.parse],
	[builtins.JSONB, JSON.parse],
]);

const TYPE_NAMES = new Map<number, string>(
	Object.entries(builtins).map(([name, type]) => [type, name.toLowerCase()]),
);

// A type with no parser stays as its text. INT8 and NUMERIC do, since a JavaScript number would round them after
// about 15 digits.
export function parserOf(type: number): Parser {
	return PARSERS.get(type) ?? ((text) => text);
}

// The database's name for a type. node-postgres knows most of them, but not an array's, so the rest are
// given by number.
export function typeNameOf(type: number): string {
	return TYPE_NAMES.get(type) ?? String(type);
}

// NaN and infinity stay as text, since JSON has no number for them.
function toNumber(text: string): JsonValue {
	const value = Number(text);
	return Number.isFinite(value) ? value : text;
}

// 2026-01-01 07:30:00+00 becomes 2026-01-01T07:30:00+00:00
function toIsoTimestamp(text: string): JsonValue {
	return text.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00");
}
