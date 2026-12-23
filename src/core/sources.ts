// Tables and views the app binds by their shape. The databases already have them, and the SDK never
// creates or changes them, so a binding names only the columns the app reads or writes.
import { getColumns } from "drizzle-orm";
import {
	getViewConfig,
	snakeCase,
	type AnyPgColumnBuilder,
	type PgColumn,
	type PgTable,
	type PgView,
} from "drizzle-orm/pg-core";

type Columns = Record<string, AnyPgColumnBuilder>;

// The columns whose value is another binding's primary key, such as a trade's instrument, which is its
// position's key. Clients read the two together.
type References<C extends Columns> = { [K in keyof C]?: () => object };

// A binding's name, its columns, and the bindings its columns refer to
export interface Shape {
	name: string;
	columns: Record<string, PgColumn>;
	references: Record<string, () => object>;
}

const shapes = new WeakMap<object, Shape>();

// The shape of a table or view that table() or view() bound
export function shapeOf(binding: object): Shape {
	const shape = shapes.get(binding);
	if (!shape)
		throw new Error(
			"Only a table or view bound with table() or view() has a shape",
		);
	return shape;
}

// A view's row for a row of a table, such as a trade's limit_checks row
export interface Row {
	name: string;
	view: PgView;
	// The view's primary key, and the table's column whose value it matches
	match: PgColumn;
	by: PgColumn;
	// The view's per, if it has one
	per?: PgColumn;
}

// A column of a view's row, which a workflow reads when its row enters a status. T is the column's type.
export interface Value<T> {
	row: Row;
	key: string;
	negated: boolean;
	type?: T;
}

// A table, by its columns
export function table<N extends string, C extends Columns>(
	name: N,
	columns: C,
	options: { references?: References<C> } = {},
) {
	// A column, such as instrumentId, is the database's instrument_id
	const bound = snakeCase.table(name, columns);
	shapes.set(bound, {
		name,
		columns: getColumns<PgTable>(bound),
		references: (options.references ?? {}) as Shape["references"],
	});
	return bound;
}

// A view, by its columns. per is a column of the rows the view answers for, such as a trade's
// instrument, whose rows share the view's rows. A workflow that reads the view takes turns for each
// value of it, so two reads can't both count on the same rows. A view with no per has every read take
// its turn.
export function view<N extends string, C extends Columns>(
	name: N,
	columns: C,
	options: { per?: PgColumn; references?: References<C> } = {},
) {
	const bound = snakeCase.view(name, columns).existing();
	const viewColumns = getViewConfig(bound).selectedFields as Record<
		string,
		PgColumn
	>;
	const added = {
		// The view's row whose primary key is the value of this column of a table's row
		row: (by: PgColumn): { [K in keyof C]: Value<C[K]["_"]["data"]> } => {
			const primary = Object.values(viewColumns).find(
				(column) => column.primary,
			);
			if (!primary)
				throw new Error(`${name} has no primary key to find a row by`);
			const row: Row = {
				name,
				view: bound,
				match: primary,
				by,
				per: options.per,
			};
			return Object.fromEntries(
				Object.keys(columns).map((key) => [key, { row, key, negated: false }]),
			) as {
				[K in keyof C]: Value<C[K]["_"]["data"]>;
			};
		},
	};
	// Drizzle answers for the view's columns, so the row function goes in front of it
	const proxy = new Proxy(bound, {
		get: (target, prop) =>
			prop in added
				? added[prop as keyof typeof added]
				: Reflect.get(target, prop),
	}) as typeof bound & typeof added;
	shapes.set(proxy, {
		name,
		columns: viewColumns,
		references: (options.references ?? {}) as Shape["references"],
	});
	return proxy;
}
