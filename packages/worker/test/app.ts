// An app with only a mutation
import { app, mutation } from "@tycoworks/colada";

export default app({
	port: 9080,
	mutations: { hello: mutation({ handler: () => "hello world" }) },
});
