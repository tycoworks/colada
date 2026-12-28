// Follows each piece of work through the services, as an OpenTelemetry trace
import { context, propagation, trace, type Context } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
	setGlobalErrorHandler,
	W3CTraceContextPropagator,
} from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import {
	detectResources,
	serviceNameEnvDetector,
} from "@opentelemetry/resources";
import { BatchSpanProcessor, TracerProvider } from "@opentelemetry/sdk-trace";
import { env } from "./env.ts";
import { log } from "./log.ts";

// Gives each piece of work a trace, whose id is in its log entries. OpenTelemetry's own settings name the service, and
// say where its traces go. They go nowhere without an address.
export function startTracing(): void {
	const address = env("OTEL_EXPORTER_OTLP_ENDPOINT", "");
	const provider = new TracerProvider({
		resource: detectResources({ detectors: [serviceNameEnvDetector] }),
		// The exporter reads the address itself
		spanProcessors:
			address === ""
				? []
				: [new BatchSpanProcessor({ exporter: new OTLPTraceExporter() })],
	});
	context.setGlobalContextManager(new AsyncLocalStorageContextManager());
	propagation.setGlobalPropagator(new W3CTraceContextPropagator());
	trace.setGlobalTracerProvider(provider);
	setGlobalErrorHandler(logUnsent);
	// Sends the last traces once the service has stopped
	process.once("beforeExit", () => {
		provider.shutdown().catch(logUnsent);
	});
}

function logUnsent(error: unknown) {
	log.warn({ err: error }, "Some traces weren't sent");
}

// The same items, with the work that makes each one done in a context. OpenTelemetry only does this for a function.
export function within<T>(
	work: Context,
	items: AsyncIterable<T>,
): AsyncIterable<T> {
	const iterator = items[Symbol.asyncIterator]();
	const end = async (): Promise<IteratorResult<T>> => {
		await iterator.return?.();
		return { done: true, value: undefined };
	};
	return {
		[Symbol.asyncIterator]: () => ({
			next: context.bind(work, () => iterator.next()),
			return: context.bind(work, end),
		}),
	};
}
