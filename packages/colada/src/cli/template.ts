// The files that are the same for every app
import { copyFile } from "node:fs/promises";
import { join } from "node:path";

const TEMPLATE = new URL("../../template/", import.meta.url);

export async function copyTemplate(file: string, dir: string): Promise<void> {
	await copyFile(new URL(file, TEMPLATE), join(dir, file));
}
