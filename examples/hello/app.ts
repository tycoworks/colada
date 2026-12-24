// Says hello every five seconds, for as long as the worker runs
import { setTimeout } from "node:timers/promises";
import { app } from "@tycoworks/colada";

export default app({
	main: async () => {
		while (true) {
			console.log("hello world");
			await setTimeout(5_000);
		}
	},
});
