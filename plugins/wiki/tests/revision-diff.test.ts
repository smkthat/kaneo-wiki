// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { expect, it } from "vitest";
import type { Revision, RevisionMaterials } from "../src/contracts.js";
import { compareRevisions } from "../src/web/comparison/revision-diff.js";
import { createWikiExtensions, parseWikiMarkdown } from "../src/shared/document/markdown.js";

const empty: RevisionMaterials = {
  assets: [],
  taskIds: [],
  documents: [],
  unavailableTasks: 0,
};
function revision(content: string, materials: RevisionMaterials | null = empty): Revision {
  return {
    revision: 1,
    content,
    title: "Release notes",
    restoredFrom: null,
    authorId: "me",
    createdAt: "2026-01-01T00:00:00Z",
    materials,
  };
}

it("isolates changed words, title and formatting without modifying the documents", () => {
  const old = revision("A quick walk in the park.\n\nRead the **complete guide** now.");
  const current = {
    ...revision("A longer walk in the park.\n\nRead the *complete guide* now."),
    title: "Release summary",
  };
  const diff = compareRevisions(old, current);
  expect(diff.changes).toEqual(["Title", "Text", "Formatting"]);
  expect(diff.before.title).toEqual([{ text: "Release " }, { text: "notes", change: 0 }]);
  expect(diff.after.title).toEqual([{ text: "Release " }, { text: "summary", change: 0 }]);
  // First paragraph, two block boundaries and "Read the " precede the marked words.
  expect(diff.before.decorations.find().map((d) => [d.from, d.to])).toEqual([
    [3, 8],
    [37, 51],
  ]);
  expect(diff.after.decorations.find().map((d) => [d.from, d.to])).toEqual([
    [3, 9],
    [38, 52],
  ]);
  expect(old.content).toContain("**complete guide**");
});
it("recognizes block attributes and changed link URLs even when the words match", () => {
  const diff = compareRevisions(
    revision("## Title\n\n[details](https://one.test)"),
    revision("### Title\n\n[details](https://two.test)"),
  );
  expect(diff.changes).toEqual(["Structure", "Formatting"]);
  expect(diff.before.decorations.find().map((d) => [d.from, d.to])).toEqual([
    [0, 7],
    [8, 15],
  ]);
  expect(diff.after.decorations.find().length).toBe(2);
});
it("keeps Unicode graphemes intact in visual and plain text comparisons", () => {
  const diff = compareRevisions(revision("Hi 😀!"), revision("Hi 😁!"));
  expect(diff.before.decorations.find().map((d) => [d.from, d.to])).toEqual([[4, 6]]);
  const source = compareRevisions(revision("<div>Hi 😀</div>"), revision("<div>Hi 😁</div>"));
  expect(source.after.source?.find((s) => s.change === 0)?.text).toBe("😁");
});
it("displays equivalent Markdown source changes and escaped unrenderable source", () => {
  const source = compareRevisions(revision("_Guide_"), revision("*Guide*"));
  expect(source.changes.length).toBeGreaterThan(0);
  expect(source.before.source?.map((s) => s.text).join("")).toBe("_Guide_");
  expect(source.after.source?.map((s) => s.text).join("")).toBe("*Guide*");
  const unsafe = compareRevisions(revision("Guide"), revision("<iframe src='https://invalid'></iframe>"));
  expect(unsafe.after.source?.map((s) => s.text).join("")).toContain("<iframe");
});
it("separates distant changes in a long page", () => {
  const body = `\n\n${"Unchanged paragraph. ".repeat(600)}\n\n`;
  const diff = compareRevisions(revision(`Alpha${body}Water`), revision(`Beta${body}Grass`));
  expect(diff.changes).toHaveLength(2);
  expect(diff.after.decorations.find().every((range) => range.to - range.from < 10)).toBe(true);
});
it("compares visible material membership and skips unknown snapshots", () => {
  const older = revision("Page");
  const current = revision("Page", {
    assets: [{ id: "f", filename: "preview.png", mimeType: "image/png", size: 5 }],
    taskIds: ["task"],
    unavailableTasks: 1,
    documents: [{ id: "d", title: "Plan", url: "/plan" }],
  });
  const diff = compareRevisions(older, current);
  expect(diff.changes).toEqual(["Attachment", "Task link", "Related document", "Unavailable tasks"]);
  expect(diff.after.materials.size).toBe(4);
  expect(diff.before.materials.size).toBe(0);
  expect(compareRevisions(revision("Page", null), current).changes).toHaveLength(0);
  expect(compareRevisions(current, current).changes).toHaveLength(0);
});

it("renders an inserted word and a matching marker in read-only editor views", () => {
  const old = revision("A plan.");
  const current = revision("A new plan.");
  const diff = compareRevisions(old, current);
  for (const [side, snapshot] of [
    [diff.before, old],
    [diff.after, current],
  ] as const) {
    const root = document.createElement("div");
    const editor = new Editor({
      element: root,
      editable: false,
      extensions: createWikiExtensions(),
      onBeforeCreate: ({ editor }) => {
        editor.options.content = parseWikiMarkdown(editor, snapshot.content).toJSON();
      },
      editorProps: { decorations: () => side.decorations },
    });
    try {
      const highlight = root.querySelector("[data-wiki-change]");
      expect(highlight?.textContent).toBe(side === diff.before ? "" : "new ");
      expect(editor.state.doc.textContent).toBe(snapshot.content);
    } finally {
      editor.destroy();
    }
  }
});
