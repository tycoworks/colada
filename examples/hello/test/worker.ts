// The hello app with a mutation, and the port its worker listens on. colada's App has neither yet.
import app from "../app.ts";

export default {
	...app,
	port: 9080,
	mutations: { hello: { handler: () => "hello world" } },
};
