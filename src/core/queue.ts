// A queue for each key. Handlers under one key run one call at a time, and later calls wait their
// turn. Other keys run alongside. Restate runs it today, as a virtual object that only the SDK's own
// calls can reach.
import * as restate from "@restatedev/restate-sdk";
import { context, isFailure, type Context } from "../connectors/context.ts";

// A handler, and what it does if it fails for good, before the key's next call runs
interface Handler<I, O> {
	run: (input: I, context: Context) => Promise<O>;
	failed?: (input: I, context: Context) => Promise<unknown>;
}

// Each handler as Restate calls it
type RestateHandlers<H> = {
	[K in keyof H]: H[K] extends Handler<infer I, infer O>
		? (ctx: restate.ObjectContext, input: I) => Promise<O>
		: never;
};

export function queue<
	N extends string,
	// Each handler takes its own input and output types, which only any lets one record hold
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	H extends Record<string, Handler<any, any>>,
>(name: N, handlers: H) {
	const restateHandlers = Object.fromEntries(
		Object.entries(handlers).map(([handler, { run, failed }]) => [
			handler,
			async (ctx: restate.ObjectContext, input: unknown) => {
				const handlerContext = context(ctx);
				try {
					return (await run(input, handlerContext)) as unknown;
				} catch (error) {
					if (failed && isFailure(error)) await failed(input, handlerContext);
					throw error;
				}
			},
		]),
	) as unknown as restate.ObjectOpts<RestateHandlers<H>>;
	return restate.object<N, RestateHandlers<H>>({
		name,
		options: { journalRetention: { days: 30 }, ingressPrivate: true },
		handlers: restateHandlers,
	});
}
