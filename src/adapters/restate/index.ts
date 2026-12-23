// Restate, as an app's engine
import type { Engine, Setting } from "../../core/index.ts";
import { run } from "./run.ts";

// The port it listens on, where Restate calls it
export function restate(port: Setting): Engine {
	return { run: run(port) };
}
