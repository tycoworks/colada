// What callers read
export interface Source {
	// The name callers use for it
	name: string;
	// The table or view it reads in the database. We call either one a view.
	view: string;
	// How callers can read it by itself. They can also read any source nested in another.
	serve: Operation[];
	key: Column;
	// Both by the names callers use
	columns: Map<string, Column>;
	relationships: Map<string, Relationship>;
}

export const Operation = {
	Query: "query",
	Subscription: "subscription",
} as const;
export type Operation = (typeof Operation)[keyof typeof Operation];

export interface Column {
	// The name callers use for it
	name: string;
	// The view's name for it
	from: string;
	type: PostgresType;
	// Its enum, if it has one. The view holds its values as text.
	enum?: Enum;
}

export interface Enum {
	name: string;
	// Lowest first
	values: string[];
}

// The rows of another source that match a row of this one, by a foreign key between their views. From
// the view with the foreign key, that's one row at most. From the view it references, it's many.
export interface Relationship {
	source: Source;
	// The columns that match, by their names in the two views
	column: string;
	relatedColumn: string;
	many: boolean;
}

// The types a column can have, by their names in Postgres's catalog
export const PostgresType = {
	Int2: "int2",
	Int4: "int4",
	Int8: "int8",
	Float4: "float4",
	Float8: "float8",
	Numeric: "numeric",
	Text: "text",
	Varchar: "varchar",
	Bpchar: "bpchar",
	Bool: "bool",
	Uuid: "uuid",
	Timestamp: "timestamp",
	Timestamptz: "timestamptz",
	Date: "date",
	Time: "time",
	Interval: "interval",
	Json: "json",
	Jsonb: "jsonb",
	Bytea: "bytea",
} as const;
export type PostgresType = (typeof PostgresType)[keyof typeof PostgresType];
