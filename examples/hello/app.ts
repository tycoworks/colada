// Says hello when a client calls it
import { app, mutation } from "@tycoworks/colada";

export default app({
	port: 9080,
	mutations: {
		hello: mutation({ handler: () => "hello world" }),
	},
});
