import { expect, it, vi } from "vitest";
import * as Y from "yjs";
import type { SyncInput, SyncResult } from "../src/sync.js";
import { decode, encode, LiveSession } from "../src/web/live/session.js";

function fixture() {
	const remote = new Y.Doc();
	const initial = {
		revision: 1,
		content: "",
		authorId: null,
		id: "p",
		parentId: null,
		position: 0,
		title: "Start",
		updatedAt: "",
		deletedAt: null,
	};
	const open = {
		page: initial,
		vector: encode(Y.encodeStateVector(remote)),
		update: encode(Y.encodeStateAsUpdate(remote)),
		generation: "room",
	};
	const post = vi.fn(async (input: SyncInput): Promise<SyncResult> => {
		if (input.update) Y.applyUpdate(remote, decode(input.update));
		return {
			generation: "room",
			vector: encode(Y.encodeStateVector(remote)),
			update: encode(Y.encodeStateAsUpdate(remote, decode(input.vector))),
			peers: [],
			page: {
				...initial,
				revision: 2,
				content: remote.getText().toString(),
				title: input.title?.value ?? initial.title,
			},
		};
	});
	const client = new LiveSession(open, post, () => {});
	return { client, remote, post, open };
}

it("keeps changes made during a request and merges a simultaneous remote edit", async () => {
	const { client, remote } = fixture();
	try {
		const text = client.doc.getText();
		text.insert(0, "A");
		remote.getText().insert(0, "B");
		const send = client.sync();
		text.insert(text.length, "C");
		await send;
		expect(client.getSnapshot().dirty).toBe(true);
		await client.sync();
		expect(remote.getText().toString()).toBe(text.toString());
		expect([...text.toString()].sort()).toEqual(["A", "B", "C"]);
		expect(client.getSnapshot().dirty).toBe(false);
		text.delete(0, text.length);
		await client.sync();
		expect(remote.getText().length).toBe(0);
	} finally {
		client.destroy();
		remote.destroy();
	}
});
it("retries a disconnected writer and never acknowledges an invalidated draft", async () => {
	const { client, remote, post } = fixture();
	try {
		client.doc.getText().insert(0, "Offline");
		post.mockRejectedValueOnce(new Error("network"));
		await client.sync();
		expect(client.getSnapshot()).toMatchObject({
			dirty: true,
			status: "offline",
		});
		await client.sync();
		expect(remote.getText().toString()).toBe("Offline");
		client.setTitle("Edited");
		post.mockRejectedValueOnce(
			Object.assign(new Error("wiki_generation_conflict"), { status: 409 }),
		);
		await client.sync();
		expect(client.getSnapshot()).toMatchObject({
			dirty: true,
			status: "stale",
			title: "Edited",
		});
	} finally {
		client.destroy();
		remote.destroy();
	}
});
it("preserves a conflicting title and submits only an explicit resolution", async () => {
	const { client, remote, post } = fixture();
	try {
		client.setTitle("Private draft");
		post.mockRejectedValueOnce(
			Object.assign(new Error("wiki_title_conflict"), { status: 409 }),
		);
		await client.sync();
		await client.sync();
		expect(post.mock.calls.at(-1)?.[0].title).toBeUndefined();
		expect(client.getSnapshot()).toMatchObject({
			titleConflict: true,
			title: "Private draft",
		});
		client.resolveTitle(true);
		await client.sync();
		expect(post.mock.calls.at(-1)?.[0].title?.value).toBe("Private draft");
	} finally {
		client.destroy();
		remote.destroy();
	}
});

it("keeps a title revert protected while the original write is in flight", async () => {
	const { client, remote, post } = fixture();
	try {
		client.setTitle("New ");
		const save = client.sync();
		client.setTitle("Start");
		expect(client.getSnapshot().dirty).toBe(true);
		await save;
		expect(client.getSnapshot().dirty).toBe(true);
		await client.sync();
		expect(post.mock.calls.at(-1)?.[0].title).toEqual({
			expected: "New",
			value: "Start",
		});
		expect(client.getSnapshot().dirty).toBe(false);
		client.setTitle("Another ");
		await client.sync();
		expect(client.getSnapshot().title).toBe("Another ");
	} finally {
		client.destroy();
		remote.destroy();
	}
});
it("never resubmits a revoked session and isolates pending recovery by user and page", async () => {
	const { client, remote, post, open } = fixture();
	post.mockRejectedValueOnce(
		Object.assign(new Error("revoked"), { status: 403 }),
	);
	await client.sync();
	client.doc.getText().insert(0, "Pending");
	expect(client.getSnapshot()).toMatchObject({ status: "denied", dirty: true });
	client.retain("alice/page");
	client.leave();
	expect(post).toHaveBeenCalledTimes(1);
	const other = LiveSession.resume("bob/page", open, post, () => {});
	const restored = LiveSession.resume(
		"alice/page",
		{ ...open, generation: "new" },
		post,
		() => {},
	);
	try {
		expect(other.doc.getText().length).toBe(0);
		expect(restored.doc.getText().toString()).toBe("Pending");
		expect(restored.getSnapshot()).toMatchObject({
			status: "stale",
			dirty: true,
		});
		await restored.sync();
		expect(post).toHaveBeenCalledTimes(1);
	} finally {
		restored.destroy();
		other.destroy();
		remote.destroy();
	}
});

it("keeps a local title revert across a remount after the server accepted a previous title", async () => {
	const { client, remote, post, open } = fixture();
	client.setTitle("Temporary");
	const write = client.sync();
	client.setTitle("Start");
	client.retain("alice/rename");
	client.leave();
	await write;
	const session = LiveSession.resume(
		"alice/rename",
		{ ...open, page: { ...open.page, title: "Temporary", revision: 2 } },
		post,
		() => {},
	);
	try {
		expect(session.getSnapshot()).toMatchObject({
			title: "Start",
			titleConflict: true,
			dirty: true,
		});
	} finally {
		session.destroy();
		remote.destroy();
	}
});
