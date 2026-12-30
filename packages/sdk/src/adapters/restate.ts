import type { Engine } from "../config/engine.ts";

/** Uses Restate as the app's engine */
export function restate(settings: Engine): Engine {
	return settings;
}
