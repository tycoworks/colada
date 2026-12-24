// Says hello when a client calls it
import { app, mutation } from "@tycoworks/colada";

export default app({
	mutations: {
		hello: mutation({ handler: () => "hello world" }),
	},
});
