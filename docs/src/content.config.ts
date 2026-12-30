import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";
import type { LoaderContext } from "astro/loaders";
import { defineCollection } from "astro:content";
import { readFile } from "node:fs/promises";

// The part of the README that the home page shows too
const HOME_PAGE = /<!-- home page: start -->(.+)<!-- home page: end -->/s;

export const collections = {
	docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
	readme: defineCollection({ loader: { name: "readme", load: loadReadme } }),
};

async function loadReadme(context: LoaderContext) {
	const path = new URL("../README.md", context.config.root);
	const readme = await readFile(path, "utf8");
	const part = HOME_PAGE.exec(readme)?.[1];
	if (part === undefined) {
		throw new Error("The README doesn't mark its part of the home page");
	}
	const rendered = await context.renderMarkdown(part);
	context.store.set({ id: "home", data: {}, rendered });
}
