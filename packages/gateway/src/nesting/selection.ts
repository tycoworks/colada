// What a request asks of a source's rows, and of the rows nested in them
import type { Column, View } from "@tycoworks/colada-common";
import type { Relationship } from "../config/types.ts";
import type { Arguments } from "../database/arguments.ts";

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

// The same selection with each view's key as its first column, whether or not the request selects it, since it tells
// rows apart
export function withKeys(
	{ key }: View,
	{ columns, args, related }: Selection,
): Selection {
	const others = columns.filter(({ name }) => name !== key.name);
	return {
		columns: [key, ...others],
		args,
		related: related.map(({ name, relationship, selection }) => ({
			name,
			relationship,
			selection: withKeys(relationship.source.view, selection),
		})),
	};
}
