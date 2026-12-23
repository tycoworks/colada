// Restate, as an app's engine
import type { Engine } from "../../core/index.ts";
import { run } from "./run.ts";

export function restate(): Engine {
	return { run };
}
