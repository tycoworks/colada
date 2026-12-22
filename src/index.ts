// The SDK: everything an app's code uses, and the only module it imports. The core underneath it stays
// out of sight.
export {
	app,
	defineConfig,
	env,
	read,
	table,
	view,
	type App,
	type Config,
} from "./core/index.ts";
export { insert, update } from "./sdk/operations.ts";
export { not, workflow, type Workflow } from "./sdk/workflow.ts";
