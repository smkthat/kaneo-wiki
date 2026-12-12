import { prosemirrorToYDoc } from "@tiptap/y-tiptap";
import { Editor } from "@tiptap/core";
import { expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
	mergeDocument,
	seedDocument,
} from "../src/server/collaboration/document.js";
import { createPresence } from "../src/server/collaboration/presence.js";
import {
	createWikiExtensions,
	parseWikiMarkdown,
} from "../src/web/editor/markdown.js";

it("keeps unchanged Markdown bytes and merges independent text runs in an empty paragraph", () => {
	const source =
		"##  Title\n\n**bold** and [`code`](https://example.com)\n\n| A | B |\n|---|---|\n| a | b |\n";
	const saved = seedDocument(source);
	const editor = new Editor({
		element: null,
		extensions: createWikiExtensions(),
		content: { type: "doc", content: [{ type: "paragraph" }] },
	});
	const untouched = prosemirrorToYDoc(
		parseWikiMarkdown(editor, source),
		"default",
	);
	expect(
		mergeDocument(
			source,
			saved.state,
			Buffer.from(
				Y.encodeStateAsUpdate(untouched, Y.encodeStateVector(untouched)),
			).toString("base64"),
		).content,
	).toBe(source);
	untouched.destroy();
	editor.destroy();

	const empty = seedDocument("");
	function insert(value: string) {
		const client = new Y.Doc();
		const frag = client.getXmlFragment("default");
		Y.applyUpdate(client, empty.state);
		const text = new Y.XmlText();
		text.insert(0, value, { bold: {} });
		(frag.get(0) as Y.XmlElement).insert(0, [text]);
		return Buffer.from(Y.encodeStateAsUpdate(client, empty.vector)).toString(
			"base64",
		);
	}
	const first = mergeDocument("", empty.state, insert("X"));
	const second = mergeDocument(first.content, first.state, insert("Y"));
	expect(second.content).toMatch(/^\*\*(XY|YX)\*\*$/);
});

it("does not save hidden root attributes or out-of-order updates", () => {
	const saved = seedDocument("Open");
	const hidden = new Y.Doc();
	hidden.getMap("default").set("hidden", "value");
	const hiddenData = Buffer.from(Y.encodeStateAsUpdate(hidden)).toString(
		"base64",
	);
	expect(() => mergeDocument("Open", saved.state, hiddenData)).toThrow();

	const pending = new Y.Doc();
	const text = new Y.XmlText();
	pending.getXmlFragment("default").insert(0, [text]);
	const missing = Y.encodeStateVector(pending);
	text.insert(0, "pending");
	expect(() =>
		mergeDocument(
			"Open",
			saved.state,
			Buffer.from(Y.encodeStateAsUpdate(pending, missing)).toString("base64"),
		),
	).toThrow();
});

it("evicts disconnected selections and isolates rooms and generations", () => {
	const exchange = createPresence();
	const now = vi.spyOn(Date, "now").mockReturnValue(1000);
	try {
		const presence = { clientId: 42, cursor: null };
		exchange("room", "editor", presence);
		expect(exchange("other", "writer")).toEqual([]);
		expect(exchange("room", "writer")).toHaveLength(1);
		now.mockReturnValue(21001);
		expect(exchange("room", "writer")).toEqual([]);
	} finally {
		now.mockRestore();
	}
});
