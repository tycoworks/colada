/** A database the app reads, through colada's connector */
export interface Database {
	/** The host it's on */
	host: string;
	/** The port it's on */
	port: number;
	/** The user to connect as */
	user: string;
	/** The name of the database */
	name: string;
	/**
	 * The Kubernetes Secret that holds the user's password, under the key password. It has to be in the namespace the app
	 * is installed in.
	 */
	passwordSecret: string;
	/** The most queries running at once. More than that wait for a connection. */
	maxQueries: number;
	/** The most subscriptions open at once */
	maxSubscriptions: number;
	/** How long a call waits for a connection, in milliseconds */
	connectionTimeoutMs: number;
}
