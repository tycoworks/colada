// A mutation: a function a client calls, which the worker runs on Restate
export interface Mutation {
	handler: () => unknown;
}

// Apps can't have mutations yet
// export function mutation(definition: Mutation): Mutation {
// 	return definition;
// }
