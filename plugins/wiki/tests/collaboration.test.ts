import { Editor } from "@tiptap/core";
import { prosemirrorToYDoc } from "@tiptap/y-tiptap";
import { expect, it, vi } from "vitest";
import * as Y from "yjs";
import { mergeDocument, seedDocument } from "../src/server/collaboration/document.js";
import { splitWikiSource } from "../src/domain/source-body.js";
import { publishedTaskOccurrences } from "../src/shared/document/task-source.js";
import { createPresence } from "../src/server/collaboration/presence.js";
import { createWikiExtensions, parseWikiMarkdown } from "../src/shared/document/markdown.js";

it("keeps unchanged Markdown bytes and merges independent text runs in an empty paragraph", () => {
  const source = "##  Title\n\n**bold** and [`code`](https://example.com)\n\n| A | B |\n|---|---|\n| a | b |\n";
  const saved = seedDocument(source);
  const editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  const untouched = prosemirrorToYDoc(parseWikiMarkdown(editor, source), "default");
  expect(
    mergeDocument(
      source,
      saved.state,
      Buffer.from(Y.encodeStateAsUpdate(untouched, Y.encodeStateVector(untouched))).toString("base64"),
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
    return Buffer.from(Y.encodeStateAsUpdate(client, empty.vector)).toString("base64");
  }
  const first = mergeDocument("", empty.state, insert("X"));
  const second = mergeDocument(first.content, first.state, insert("Y"));
  expect(second.content).toMatch(/^\*\*(XY|YX)\*\*$/);
});

it("adds and removes the only task text link after exposing a leading rule", () => {
  let source = "Intro\n\n***\n\nversion: 1\n\n***\n\nBody";
  let stored = seedDocument(source);
  for (const linked of [true, false]) {
    const client = new Y.Doc();
    try {
      Y.applyUpdate(client, stored.state);
      const root = client.getXmlFragment("default");
      const text = (root.get(root.length - 1) as Y.XmlElement).get(0) as Y.XmlText;
      if (linked) {
        root.delete(0, 1);
        text.format(0, text.length, {
          wikiEntityLink: { kind: "task", id: "fixture-task" },
        });
      } else {
        text.delete(0, text.length);
      }
      const update = Buffer.from(Y.encodeStateAsUpdate(client, stored.vector));
      const merged = mergeDocument(source, stored.state, update.toString("base64"));
      source = merged.content;
      expect(splitWikiSource(source).kind).toBe("plain");
      expect(publishedTaskOccurrences(source).map((range) => range.taskId)).toEqual(linked ? ["fixture-task"] : []);
      stored = merged;
    } finally {
      client.destroy();
    }
  }
});

it("preserves rich content and entity ids in the collaborative projection", () => {
  const paragraph = {
    type: "paragraph",
    attrs: { textAlign: "right" },
    content: [
      {
        type: "text",
        text: "A label",
        marks: [
          { type: "textStyle", attrs: { fontSize: "18px" } },
          { type: "wikiEntityLink", attrs: { kind: "page", id: "page_2" } },
        ],
      },
      { type: "wikiEntityMention", attrs: { kind: "user", id: "me" } },
      { type: "inlineMath", attrs: { latex: "x+2" } },
    ],
  };
  const source = [
    paragraph,
    { type: "wikiEntityCard", attrs: { kind: "task", id: "task_1" } },
    { type: "wikiCallout", content: [paragraph] },
    { type: "video", attrs: { src: "https://example.com/v.mp4" } },
  ]
    .map((node) => `:::wiki rich ${JSON.stringify(node)}`)
    .join("\n\n");
  const stored = seedDocument(source);
  const doc = new Y.Doc();
  const root = doc.getXmlFragment("default");
  Y.applyUpdate(doc, stored.state);
  const text = (root.get(0) as Y.XmlElement).get(0) as Y.XmlText;
  text.insert(0, "New ");
  const merged = mergeDocument(
    source,
    stored.state,
    Buffer.from(Y.encodeStateAsUpdate(doc, stored.vector)).toString("base64"),
  );
  expect(merged.content).toContain("New ");
  expect(merged.content).toContain("task_1");
  expect(merged.content).toContain("wikiEntityLink");
  expect(merged.content).toContain("example.com/v.mp4");
  expect(() => seedDocument(merged.content)).not.toThrow();
  doc.destroy();
});

it("does not save hidden root attributes or out-of-order updates", () => {
  const saved = seedDocument("Open");
  const hidden = new Y.Doc();
  hidden.getMap("default").set("hidden", "value");
  const hiddenData = Buffer.from(Y.encodeStateAsUpdate(hidden)).toString("base64");
  expect(() => mergeDocument("Open", saved.state, hiddenData)).toThrow();

  const pending = new Y.Doc();
  const text = new Y.XmlText();
  pending.getXmlFragment("default").insert(0, [text]);
  const missing = Y.encodeStateVector(pending);
  text.insert(0, "pending");
  expect(() =>
    mergeDocument("Open", saved.state, Buffer.from(Y.encodeStateAsUpdate(pending, missing)).toString("base64")),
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
