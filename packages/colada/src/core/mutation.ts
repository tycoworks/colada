// A mutation: a function a client calls, which the worker runs on Restate
export interface Mutation {
	handler: () => unknown;
}

export function mutation(definition: Mutation): Mutation {
	return definition;
}
