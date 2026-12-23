// Restate, as an app's engine
import type { Engine } from "../../core/index.ts";
import { serve } from "./serve.ts";

export function restate(): Engine {
	return { serve };
}
