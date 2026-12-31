/** A durable execution engine, which calls the app's code */
export interface Engine {
	/** The port the engine calls the app's code on */
	port: number;
	/** How many days the engine remembers a call to a function after the call finishes */
	retentionDays: number;
	/**
	 * How long a handler can run, in milliseconds, before the engine takes it for stuck and starts it again. That doesn't
	 * stop the first run, so this has to be longer than any handler takes.
	 */
	handlerTimeoutMs: number;
}
