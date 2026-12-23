// The worker, which runs an app's mutations inside its image. App code never imports it.
import { withReplicas } from "drizzle-orm/pg-core";
import type { App } from "../core/index.ts";

// Connects the app's databases, then hands the app to its engine
export function start(app: App): Promise<void> {
	// Writes and reads go to the primary. A read of the replica's views goes to db.$replica.
	const db = withReplicas(app.config.primary.connect(), [
		app.config.replica.connect(),
	]);
	return app.config.engine.run(app, db);
}
