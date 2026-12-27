// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { expect, it, onTestFinished, vi } from "vitest";
import { createWikiExtensions, parseWikiMarkdown, serializeWikiMarkdown } from "../src/shared/document/markdown.js";
import { copySelection, pasteSelection } from "../src/web/components/editor/wiki-clipboard.js";

const mime = "application/x-kaneo-wiki+json";
function editor(source = ":::wiki syntax 2\n\n") {
  vi.stubGlobal("ClipboardEvent", Event);
  const instance = new Editor({
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  instance.commands.setContent(parseWikiMarkdown(instance, source));
  instance.commands.setTextSelection(1);
  onTestFinished(() => {
    instance.destroy();
    vi.unstubAllGlobals();
  });
  return instance;
}
function clipboard(payload?: unknown, text = "Recovered") {
  const data = new Map<string, string>([["text/plain", text]]);
  if (payload) data.set(mime, JSON.stringify(payload));
  return {
    data,
    event: {
      type: "paste",
      preventDefault: vi.fn(),
      clipboardData: {
        files: [],
        getData: (type: string) => data.get(type) ?? "",
        setData: (type: string, value: string) => data.set(type, value),
        clearData: () => data.clear(),
      },
    } as unknown as ClipboardEvent,
  };
}

it("transfers a supported user Mention without a document envelope", () => {
  const from = editor("@[user:U1]");
  from.commands.setTextSelection({ from: 1, to: 2 });
  const copied = clipboard();
  expect(copySelection(from.view, copied.event)).toBe(true);
  expect(copied.data.get(mime)).not.toContain(":::wiki syntax");
  const into = editor();
  expect(pasteSelection(into.view, copied.event)).toBe(true);
  expect(into.state.doc.toJSON()).toEqual(from.state.doc.toJSON());
  expect(serializeWikiMarkdown(into)).toContain("@[user:U1]");
});

it("rejects unsupported non-user Mention clipboard data without dropping the fallback text", () => {
  const into = editor();
  const copied = clipboard({
    content: [{ type: "paragraph", content: [{ type: "wikiEntityMention", attrs: { kind: "task", id: "T1" } }] }],
  });
  pasteSelection(into.view, copied.event);
  expect(into.state.doc.textContent).toBe("Recovered");
});

it.each([
  { content: [{ type: "paragraph", attrs: { unknown: "keep me" }, content: [{ type: "text", text: "discarded" }] }] },
  { content: [{ type: "paragraph", content: [{ type: "text", text: "discarded", unknown: "keep me" }] }] },
  { content: [{ type: "paragraph", content: [{ type: "text", text: "discarded" }] }], unknown: "keep me" },
])("rejects unknown structural fields before schema normalization: %j", (payload) => {
  const current = editor();
  pasteSelection(current.view, clipboard(payload).event);
  expect(current.state.doc.textContent).toBe("Recovered");
});

it("pastes names, C-looking text and external HTML as plain text with or without a current header", () => {
  for (const source of ["", ":::wiki syntax 2\n\n"]) {
    const current = editor(source);
    const plain = "@Reviewer [[task:T1]]";
    const copied = clipboard(undefined, plain);
    copied.data.set("text/html", '<span data-type="wikiEntityMention" data-kind="user" data-id="U1">Reviewer</span>');
    pasteSelection(current.view, copied.event);
    expect(current.state.doc.textContent).toBe(plain);
    expect(current.state.doc.firstChild?.childCount).toBe(1);
    expect(parseWikiMarkdown(current, serializeWikiMarkdown(current)).eq(current.state.doc)).toBe(true);
  }
});
