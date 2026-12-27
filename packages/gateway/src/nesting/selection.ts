// What a request asks of a source's rows, and of the rows nested in them
import type { Column } from "@tycoworks/colada-common";
import type { Relationship } from "../config/types.ts";
import type { Arguments } from "../database/arguments.ts";

export interface SelectionSet {
	columns: Column[];
	related: Related[];
}

// A related row or list, which goes under the relationship's name, and what the request selects in it
export interface Related {
	name: string;
	relationship: Relationship;
	// Only a list has any
	args: Arguments;
	selection: SelectionSet;
}
