// What we need from a durable execution platform, which gets work done even if something crashes halfway through
import type { Args, Values } from "@tycoworks/colada-sdk";

// One of the app's functions, ready for the platform to run
export interface Job {
	// What it takes. The platform refuses a call that doesn't fit, and doesn't run it.
	args: Args;
	// Whether only the app can run it, and not a client
	private: boolean;
	run(args: Values<Args>): Promise<unknown>;
}
