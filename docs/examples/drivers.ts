import type { busyAreas } from "./views.ts";

type Area = typeof busyAreas.$inferSelect;

// Messages the drivers near an area
export async function alertDrivers({ name, riders }: Area): Promise<void> {
	await fetch("https://messages.example.com/drivers", {
		method: "POST",
		body: `${riders} riders are waiting in ${name}`,
	});
}
