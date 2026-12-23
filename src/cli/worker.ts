// The main.ts that starts the worker in the app's image
import { relative, sep } from "node:path";

// It imports the app by its path from the folder main.ts goes in
export function main(file: string, dir: string): string {
	const path = relative(dir, file).split(sep).join("/");
	return `// Written by colada build, to start the worker
import { start } from "@tycoworks/colada/worker";
import app from "${path.startsWith(".") ? path : `./${path}`}";

await start(app);
`;
}
