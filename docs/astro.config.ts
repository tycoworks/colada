import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

const REPO = "https://github.com/tycoworks/colada";

export default defineConfig({
	site: "https://colada.build",
	// The logo is there already, for the README
	publicDir: "assets",
	integrations: [
		starlight({
			title: "Colada",
			logo: { src: "./assets/logo.svg" },
			favicon: "/logo.svg",
			customCss: ["./src/styles/theme.css"],
			editLink: { baseUrl: `${REPO}/edit/main/docs/` },
			social: [{ icon: "github", label: "GitHub", href: REPO }],
			sidebar: [
				{
					label: "Get started",
					items: [{ label: "Overview", slug: "index" }, "example-app"],
				},
				{ label: "SDK", items: ["apps", "views", "triggers", "mutations"] },
				{
					label: "Operations",
					items: ["configuration", "deployment", "monitoring"],
				},
			],
		}),
	],
});
