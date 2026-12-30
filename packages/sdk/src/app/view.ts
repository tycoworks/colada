// The views an app reads
import type { AnyPgView, PgColumns } from "drizzle-orm/pg-core";

/** A view that's already in the database */
export type View = AnyPgView<{ existing: true; selectedFields: PgColumns }>;

/** One row of a view */
export type Row<V extends View> = V["$inferSelect"];
