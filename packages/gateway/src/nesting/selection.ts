// What a request asks of a source's rows, and of the rows nested in them
import type { Column } from "@tycoworks/colada-common";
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
