import type {
	Column as ViewColumn,
	Operation,
} from "@tycoworks/colada-service";

// What callers read
export interface Source {
	// The name callers use for it
	name: string;
	// The view it reads in the database
	view: string;
	// How callers can read it by itself. They can also read any source nested in another.
	serve: Operation[];
	key: Column;
	// Both by the names callers use
	columns: Map<string, Column>;
	relationships: Map<string, Relationship>;
}

// A view's column, by the name callers use
export interface Column extends ViewColumn {
	// The view's own name for it
	from: string;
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
