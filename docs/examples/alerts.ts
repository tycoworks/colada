import type { limitBreaches } from "./views.ts";

type Breach = typeof limitBreaches.$inferSelect;

// Sends the trading desk a message
export async function alertDesk({
	symbol,
	quantity,
	limit,
}: Breach): Promise<void> {
	await fetch("https://chat.example.com/trading-desk", {
		method: "POST",
		body: `${symbol} is at ${quantity}, over its limit of ${limit}`,
	});
}
