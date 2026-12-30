/** The gateway, which serves the app's clients */
export interface Gateway {
	/** The port clients reach it on */
	port: number;
	/** Whether it serves GraphiQL, a page for trying queries in a browser */
	ui: boolean;
}
