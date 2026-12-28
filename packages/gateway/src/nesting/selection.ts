// What a request asks of a source's rows, and of the rows nested in them
import type { Column, View } from "@tycoworks/colada-common";
import type { Relationship } from "../config/types.ts";
import type { Arguments } from "../database/arguments.ts";
import { columnOf } from "../database/columns.ts";

export interface Selection {
	columns: Column[];
	// Which of the rows. A related row has none.
	args: Arguments;
	related: Related[];
}

// A related row or list, which goes under the relationship's name, and what the request selects in it
export interface Related {
	name: string;
	relationship: Relationship;
	selection: Selection;
}

// The same selection with the columns that nesting needs, whether or not the request selects them. Each view's key is
// first, since it tells rows apart, and then the columns that its lists match.
export function withKeys(
	view: View,
	{ columns, args, related }: Selection,
): Selection {
	const matched = related
		.filter(({ relationship }) => relationship.many)
		.map(({ relationship }) => columnOf(view, relationship.column));
	return {
		columns: [...new Set([view.key, ...matched, ...columns])],
		args,
		related: related.map(({ name, relationship, selection }) => ({
			name,
			relationship,
			selection: withKeys(relationship.source.view, selection),
		})),
	};
}
