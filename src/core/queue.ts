// A queue. Work under one key runs one at a time, and later work waits its turn, while other keys run
// alongside. The core names it, and an adapter runs it.
export interface Queue {
	name: string;
}

export function queue(name: string): Queue {
	return { name };
}
