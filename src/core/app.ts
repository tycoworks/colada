// An app: the code a worker runs for it
export interface App {
	// Runs when the worker starts, for as long as the worker runs
	main: () => Promise<void>;
}

export function app(definition: App): App {
	return definition;
}
