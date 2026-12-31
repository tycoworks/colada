import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";
import type { LoaderContext } from "astro/loaders";
import { defineCollection } from "astro:content";
import { readFile } from "node:fs/promises";

// The parts of the README that the home page shows too. It has headings of its own, so they're in its table of contents.
const HOME_PAGE =
	/<!-- home page: start -->(?<introduction>.+)## Features(?<features>.+)<!-- home page: end -->/s;

export const collections = {
	docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
	readme: defineCollection({ loader: { name: "readme", load: loadReadme } }),
};

async function loadReadme(context: LoaderContext) {
	const path = new URL("../README.md", context.config.root);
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
