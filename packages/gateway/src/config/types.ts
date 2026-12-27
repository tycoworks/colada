import type { Column, Operation } from "@tycoworks/colada-common";

// What callers read
export interface Source {
	// The name callers use for it
	name: string;
	// The view it reads in the database
	view: string;
	// How callers can read it by itself. They can also read any source nested in another.
	serve: Operation[];
	key: Column;
	columns: Map<string, Column>;
	// By the related source's name
	relationships: Map<string, Relationship>;
}

// The rows of another source that match a row of this one, by a foreign key between their views. From
// the view with the foreign key, that's one row at most. From the view it references, it's many.
export interface Relationship {
	source: Source;
	// The columns that match, in this source and in the other
	column: string;
	relatedColumn: string;
	many: boolean;
}
