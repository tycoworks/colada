// A service's log. Each entry is a line of JSON on standard output, where Kubernetes collects it.
import { trace } from "@opentelemetry/api";
import { pino } from "pino";
import { env } from "./env.ts";

export const log = pino({
	level: env("LOG_LEVEL", "info"),
	// Writes a level's name, where pino would write its number
	formatters: { level: (name) => ({ level: name }) },
	mixin: currentTrace,
});

// The trace that an entry belongs to, if it has one, under the names OpenTelemetry gives them
function currentTrace() {
	const span = trace.getActiveSpan()?.spanContext();
	return span === undefined
		? {}
		: { trace_id: span.traceId, span_id: span.spanId };
}
