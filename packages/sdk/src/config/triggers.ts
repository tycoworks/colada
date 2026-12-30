/** How the app's triggers follow their views */
export interface Triggers {
	/**
	 * How long a view can be quiet, in milliseconds, before a trigger on it saves the latest time. An app that restarts
	 * carries on from the last time saved, so this has to be much shorter than the history the database keeps, or a
	 * restart can look like missed changes.
	 */
	heartbeatMs: number;
}
