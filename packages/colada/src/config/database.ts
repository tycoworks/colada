// A database the app reads, through colada's connector
export interface Database {
	host: string;
	port: number;
	user: string;
	name: string;
	// The Kubernetes Secret that holds the user's password, under the key password
	passwordSecret: string;
	// The most queries running at once. More than that wait for a connection.
	maxQueries: number;
	// The most subscriptions open at once
	maxSubscriptions: number;
	// How long a call waits for a connection
	connectionTimeoutMs: number;
}
