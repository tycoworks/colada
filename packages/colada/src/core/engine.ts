// A durable execution engine, which calls the app's code
export interface Engine {
	// The port it calls the app's code on
	port: number;
}
