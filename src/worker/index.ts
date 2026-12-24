// The worker, which runs an app. App code never imports it.
import type { App } from "../core/app.ts";

// Runs the app's main until it returns
export function start(app: App): Promise<void> {
	return app.main();
}
