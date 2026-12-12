import type { WikiPage } from "./contracts.js";

// V1 Yjs state vectors and updates are standard base64. Only the server
// supplies the user ID. Clients resolve it in the current member directory.
export type SyncPeer = {
	clientId: number;
	userId: string;
	color: string;
	cursor: unknown;
};

export type SyncInput = {
	generation: string;
	revision: number;
	vector: string;
	update?: string;
	title?: { expected: string; value: string };
	presence?: { clientId: number; cursor: unknown; leave?: boolean };
};

export type SyncOpen = {
	generation: string;
	page: WikiPage;
	vector: string;
	update: string;
};

export type SyncResult = {
	generation: string;
	vector: string;
	page?: WikiPage;
	update?: string;
	peers: SyncPeer[];
};
