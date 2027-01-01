import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";
import type { LoaderContext } from "astro/loaders";
import { defineCollection } from "astro:content";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// The parts of the README that the home page shows too. It has headings of its own, so they're in its table of contents.
const HOME_PAGE =
	/<!-- home page: start -->(?<introduction>.+)## Features(?<features>.+)<!-- home page: end -->/s;

export const collections = {
	docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
	readme: defineCollection({ loader: { name: "readme", load: loadReadme } }),
};

// Astro only watches the docs for changes, so this watches the README too
async function loadReadme(context: LoaderContext) {
	const path = fileURLToPath(new URL("../README.md", context.config.root));
	await storeReadme(path, context);
	context.watcher?.add(path);
	context.watcher?.on("change", (changed) => {
		if (changed === path) {
			storeReadme(path, context).catch((error: unknown) => {
				context.logger.error(String(error));
			});
		}
	});
}

async function storeReadme(path: string, context: LoaderContext) {
	const readme = await readFile(path, "utf8");
	const parts = HOME_PAGE.exec(readme)?.groups;
	if (parts === undefined) {
		throw new Error("The README doesn't mark its parts of the home page");
	}
	for (const [id, part] of Object.entries(parts)) {
		const rendered = await context.renderMarkdown(part);
		context.store.set({ id, data: {}, body: part, rendered });
	}
}
