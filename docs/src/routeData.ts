import { defineRouteMiddleware } from "@astrojs/starlight/route-data";

// Shows the banner on every page, since Starlight only has a setting for one page at a time
export const onRequest = defineRouteMiddleware(({ locals }) => {
	locals.starlightRoute.entry.data.banner = {
		content:
			"Colada is in early development, so it's not yet recommended for production use.",
	};
});
