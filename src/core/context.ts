// What work gets while it runs: its key, and steps whose results are recorded. An adapter gives it.
export interface Context {
	// The key the work runs under, such as the instrument a check is for
	key: string;
	// Runs fn once and records its result. A retry gets the recorded result, and fn doesn't run again.
	step: <T>(name: string, fn: () => Promise<T>) => Promise<T>;
}
