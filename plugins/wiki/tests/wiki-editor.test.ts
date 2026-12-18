// @vitest-environment jsdom
import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { createWikiExtensions, requiresMarkdownSource, wikiAssetPath } from "../src/shared/document/markdown.js";

let editor: Editor | undefined;

afterEach(() => {
  editor?.destroy();
  editor = undefined;
});

describe("wiki editor compatibility", () => {
  it.each([
    '<kaneo-attachment url="/api/wiki/assets/foreign" />',
    "[example][ref]\n\n[ref]: /api/wiki/assets/foreign\n\n<unknown />",
    '<kaneo-attachment url="javascript:alert(1)" />',
    '<kaneo-attachment url="http://localhost:1337/api/wiki/assets/foreign" filename="file.txt" mime-type="text/plain" size="3" />',
    '| Value |\n| --- |\n| <kaneo-issue-link task-id="t1" /> |',
    '<img src="https://files.example/track" onerror="alert(1)" />',
    "[unsafe link](javascript:alert(1))",
    "![invalid URL](data:text/html;base64,SGVsbG8=)",
  ])("falls back to source mode without transforming the Markdown (%s)", (source) => {
    expect(requiresMarkdownSource(source)).toBe(true);
  });

  it.each([2, 3, 4, 5, 6] as const)(
    "preserves an H%s heading in visual mode without falling back to source mode",
    (level) => {
      const source = `${"#".repeat(level)} Résumé section ${level}`;
      expect(requiresMarkdownSource(source)).toBe(false);
      editor = new Editor({
        extensions: createWikiExtensions(),
        content: source,
        contentType: "markdown",
      });
      expect(editor.getHTML()).toContain(`<h${level}>Résumé section ${level}</h${level}>`);
      expect(editor.getMarkdown()).toContain(source);
      expect(editor.commands.toggleHeading({ level })).toBe(true);
      expect(editor.getHTML()).not.toContain(`<h${level}>`);
    },
  );

  it("preserves common blocks when editing Markdown", () => {
    const source =
      '# Hello 🌍\n\n**Bold** and `x < y`.\n\n[attachment](/api/wiki/assets/foreign)\n\n- [x] Done\n\n| Name |\n| --- |\n| Café |\n\n```ts\nconst x = "<widget>";\n```';
    expect(requiresMarkdownSource(source)).toBe(false);
    editor = new Editor({
      extensions: createWikiExtensions(),
      content: source,
      contentType: "markdown",
    });
    expect(editor.getJSON().content?.map((node) => node.type)).toEqual([
      "heading",
      "paragraph",
      "paragraph",
      "taskList",
      "table",
      "codeBlock",
    ]);
    editor.commands.insertContentAt(editor.state.doc.content.size, {
      type: "paragraph",
      content: [{ type: "text", text: "Appendix" }],
    });
    const markdown = editor.getMarkdown();
    expect(markdown).toContain("# Hello 🌍");
    expect(markdown).toContain("[attachment](/api/wiki/assets/foreign)");
    expect(markdown).toContain("Café");
    expect(markdown).toContain('const x = "<widget>";');
    expect(markdown).toContain("Appendix");
  });

  it("renders a Markdown image as a link without loading the resource", () => {
    const source = '![Diagram](https://files.example/diagram.png "Caption")';
    expect(requiresMarkdownSource(source)).toBe(false);
    editor = new Editor({
      extensions: createWikiExtensions(),
      content: source,
      contentType: "markdown",
    });
    const html = editor.getHTML();
    expect(html).toContain('href="https://files.example/diagram.png"');
    expect(html).not.toMatch(/<(img|iframe)\b|\ssrc=/);
    expect(editor.getMarkdown()).toContain(source);
  });

  it("delegates downloads only for valid internal attachment paths", () => {
    const assetPath = (pageId: string) =>
      `/api/plugins/wiki/projects/project-1/pages/${pageId}/assets/asset-1/download`;
    const path = assetPath("page-1");
    expect(wikiAssetPath(path)).toBe(path);
    expect(wikiAssetPath(`https://unrelated.example${path}`)).toBeNull();
    expect(wikiAssetPath(`${path}?redirect=elsewhere`)).toBeNull();
    expect(wikiAssetPath(assetPath("%2F"))).toBeNull();
    expect(wikiAssetPath(assetPath(".."))).toBeNull();
  });
});
