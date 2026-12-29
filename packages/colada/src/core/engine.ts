// A durable execution engine, which calls the app's code
export interface Engine {
	// The port it calls the app's code on
	port: number;
	// How many days it remembers a call for after it finishes
	retentionDays: number;
}
