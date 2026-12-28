// An app with only a mutation, and the port its worker listens on. colada's App has neither yet.
export default {
	port: 9080,
	mutations: { hello: { handler: () => "hello world" } },
};
