// Puts each call in its caller's trace, since the gRPC library doesn't
import type { Interceptor } from "@connectrpc/connect";
import {
	propagation,
	ROOT_CONTEXT,
	SpanKind,
	SpanStatusCode,
	trace,
	type Span,
} from "@opentelemetry/api";
import { within } from "@tycoworks/colada-common";

const tracer = trace.getTracer("connector");

// Records each query and subscription in its caller's trace, or in a new one if the caller has none
export const traceCalls: Interceptor = (next) => async (request) => {
	const response = await next(request);
	// A health check. Nobody follows those, and Kubernetes makes them all the time.
	if (!response.stream) {
		return response;
	}
	const caller = propagation.extract(ROOT_CONTEXT, request.header, {
		get: (headers, name) => headers.get(name) ?? undefined,
		keys: (headers) => [...headers.keys()],
	});
	const name = `${request.service.typeName}/${request.method.name}`;
	const span = tracer.startSpan(name, { kind: SpanKind.SERVER }, caller);
	const call = trace.setSpan(caller, span);
	const answers = within(call, response.message);
	return { ...response, message: record(span, answers, request.signal) };
};

// Records a call up to its first answer, since a subscription may never end by itself
async function* record<T>(
	span: Span,
	answers: AsyncIterable<T>,
	signal: AbortSignal,
): AsyncGenerator<T> {
	try {
		for await (const answer of answers) {
			endOnce(span);
			yield answer;
		}
	} catch (error) {
		// A call that was stopped hasn't failed
		if (span.isRecording() && !signal.aborted) {
			span.setStatus({ code: SpanStatusCode.ERROR, message: String(error) });
		}
		throw error;
	} finally {
		endOnce(span);
	}
}

function endOnce(span: Span) {
	if (span.isRecording()) {
		span.end();
	}
}
