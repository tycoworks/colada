// A service's log. Each entry is a line of JSON on standard output, where Kubernetes collects it.
import { pino } from "pino";
import { env } from "./env.ts";

export const log = pino({
	level: env("LOG_LEVEL", "info"),
	// Writes a level's name, where pino would write its number
	formatters: { level: (name) => ({ level: name }) },
});
