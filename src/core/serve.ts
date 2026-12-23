// Starts an app inside its image: connects its databases, then has its engine serve it
import { withReplicas } from "drizzle-orm/pg-core";
import type { App } from "./app.ts";

export function serve(app: App): Promise<void> {
	// Writes and reads go to the primary. A read of the replica's views goes to db.$replica.
	const db = withReplicas(app.config.primary.connect(), [
		app.config.replica.connect(),
	]);
	return app.config.engine.serve(app, db);
}
