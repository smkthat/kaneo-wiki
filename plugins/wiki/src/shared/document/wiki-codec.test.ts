import { Editor, type JSONContent, Mark, Node } from "@tiptap/core";
import { TableMap } from "@tiptap/pm/tables";
import { afterEach, expect, it, vi } from "vitest";
import { parseWikiLinks, transformWikiLinks } from "../../../scripts/wiki-links.mjs";
import { createWikiExtensions, parseWikiMarkdown, requiresMarkdownSource, serializeWikiMarkdown } from "./markdown.js";

const path = "/api/plugins/wiki/projects/project-1/pages/page-1/assets/asset-1/download";
let editor: Editor;
function open(extra: ReturnType<typeof createWikiExtensions> = []) {
  editor = new Editor({
    element: null,
    extensions: [...createWikiExtensions(), ...extra],
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  return editor;
}

afterEach(() => editor?.destroy());

function roundTrip(...content: JSONContent[]) {
  const doc = editor.schema.nodeFromJSON({ type: "doc", content });
  doc.check();
  const source = serializeWikiMarkdown(editor, doc);
  const decoded = parseWikiMarkdown(editor, source);
  expect(decoded.toJSON()).toEqual(doc.toJSON());
  return source;
}

it.each(["", "  \n", "Title\r\n=====\r\n\r\nFirst\r\n", "~~~\n:::wiki rich {}\n~~~"])(
  "keeps unchanged Markdown bytes (%j)",
  (source) => {
    open();
    const doc = parseWikiMarkdown(editor, source);
    doc.check();
    expect(serializeWikiMarkdown(editor, doc)).toBe(source);
  },
);

it("preserves code nested in links and strong marks when editing a different block", () => {
  open();
  const doc = parseWikiMarkdown(editor, `[\`file\`](${path}) and **\`text\`**\n\nLast`);
  doc.check();
  expect(
    doc
      .child(0)
      .child(0)
      .marks.map((m) => m.type.name),
  ).toEqual(expect.arrayContaining(["code", "link"]));
  expect(
    doc
      .child(0)
      .child(2)
      .marks.map((m) => m.type.name),
  ).toEqual(expect.arrayContaining(["code", "bold"]));
  const source = roundTrip(doc.child(0).toJSON(), {
    type: "paragraph",
    content: [{ type: "text", text: "Changed" }],
  });
  expect(parseWikiLinks(source).map((link) => link.href)).toEqual([path]);
  expect(source).toContain("Changed");
});

it("keeps native headings, paragraphs, code, lists, tables and quotes editable around directives", () => {
  open();
  const native = parseWikiMarkdown(
    editor,
    "## Overview\n\n> Note\n\n- Item\n\n- [x] Done\n\n| Name |\n| --- |\n| Café |\n\n~~~ts\nconst flag = true;\n~~~",
  );
  const source = roundTrip(
    ...native.toJSON().content,
    {
      type: "paragraph",
      content: [{ type: "text", text: " Important", marks: [{ type: "underline" }] }],
    },
    { type: "paragraph", content: [{ type: "text", text: "Following text" }] },
  );
  expect(source).toContain("## Overview");
  expect(source).toContain("> Note");
  expect(source).toContain("Café");
  expect(source).toContain(":::wiki ");
  expect(source).toContain("Important");
  expect(source).toMatch(/\n\nFollowing text$/);
  expect(requiresMarkdownSource(source)).toBe(false);
  const updated = parseWikiMarkdown(editor, source.replace("Important", "Changed"));
  expect(updated.child(updated.childCount - 2).textContent).toEqual(" Changed");
});

it("keeps resized images, inline assets, issue links and embed modes without raw HTML", () => {
  open();
  const source = roundTrip(
    { type: "image", attrs: { src: path, width: 315, alt: "Diagram" } },
    {
      type: "paragraph",
      content: [
        {
          type: "attachmentCard",
          attrs: {
            url: path,
            filename: "Guide.pdf",
            size: 140,
            mimeType: "application/pdf",
          },
        },
        {
          type: "kaneoIssueLink",
          attrs: { url: "/task/abc", issueKey: "TEST-1", taskId: "abc" },
        },
        {
          type: "text",
          text: "Guide",
          marks: [{ type: "underline" }, { type: "link", attrs: { href: path } }],
        },
      ],
    },
    {
      type: "embedBlock",
      attrs: { url: "https://www.youtube.com/watch?v=abc123", mode: "embed" },
    },
  );
  expect(source).not.toMatch(/<(img|iframe|kaneo-)/);
  expect(parseWikiLinks(source).map((link) => link.href)).toEqual([path, path, path]);
  const rewritten = transformWikiLinks(source, () => "assets/guide.pdf");
  expect(parseWikiMarkdown(editor, rewritten).child(0).attrs.src).toEqual("assets/guide.pdf");
});

it("round-trips extension blocks, inline atoms and marks not supported by the Markdown manager", () => {
  const attrs = () => ({ key: { default: "" } });
  open([
    Node.create({
      name: "customBox",
      group: "block",
      content: "block+",
      addAttributes: attrs,
    }),
    Node.create({
      name: "customEmoji",
      group: "inline",
      inline: true,
      atom: true,
      addAttributes: attrs,
    }),
    Mark.create({ name: "customStyle", addAttributes: attrs }),
  ]);
  const source = roundTrip({
    type: "customBox",
    attrs: { key: "info" },
    content: [
      {
        type: "paragraph",
        content: [
          { type: "customEmoji", attrs: { key: "smile" } },
          {
            type: "text",
            text: "Read this",
            marks: [{ type: "customStyle", attrs: { key: "warm" } }],
          },
        ],
      },
    ],
  });
  expect(source).toContain("Read this");
});

it("preserves literal syntax, neighboring lists, empty blocks and rich tables", () => {
  open();
  const list = parseWikiMarkdown(editor, "- a").child(0).toJSON();
  const source = roundTrip(
    list,
    list,
    { type: "paragraph" },
    { type: "paragraph", content: [{ type: "text", text: ":::wiki rich {}" }] },
    {
      type: "paragraph",
      content: [
        {
          type: "text",
          text: `<script>alert(1)</script> [file](${path})`,
          marks: [{ type: "underline" }],
        },
      ],
    },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              attrs: { colspan: 2, colwidth: [180, 210] },
              content: [{ type: "paragraph" }, { type: "paragraph" }],
            },
          ],
        },
      ],
    },
  );
  expect(parseWikiMarkdown(editor, source).childCount).toBe(6);
});

it.each([
  ":::wiki rich {",
  ":::wiki null",
  '[title][r]\n\n[r]: /reference\n\n:::wiki rich {"type":"paragraph"}',
  ':::wiki rich {"type":"image","attrs":{"src":"[asset](<javascript:alert(1)>)"}}',
  ':::wiki rich {"type":"image","attrs":{"src":"   "}}',
  ':::wiki rich {"type":"missing"}',
  ':::wiki rich {"type":"paragraph","__proto__":{}}',
  ':::wiki rich {"type":"paragraph","attrs":{"style":"position:absolute"}}',
  ':::wiki rich {"type":"heading","attrs":{"level":8}}',
  ':::wiki rich {"type":"image","attrs":{"src":"javascript:alert(1)"}}',
  ':::wiki rich {"type":"embedBlock","attrs":{"url":"data:text/html,test"}}',
  ':::wiki rich {"type":"image","attrs":{"src":"/ok","alt":["script",{},"alert(1)"]}}',
  ':::wiki rich {"type":"paragraph","content":[{"type":"heading"}]}',
  ':::wiki rich {"type":"paragraph","content":[{"type":"text","text":"x","marks":[{"type":"link","attrs":{"href":"/","rel":"opener"}}]}]}',
  ':::wiki rich {"type":"paragraph","content":[{"type":"text","text":"x","marks":[{"type":"link","attrs":{"href":"javascript:alert(1)"}}]}]}',
  '<img src="https://example.test/x">',
  "[a][id]\n\n[id]: /legacy",
])("keeps invalid or legacy input in source mode (%s)", (source) => {
  open();
  expect(requiresMarkdownSource(source)).toBe(true);
  expect(() => parseWikiMarkdown(editor, source)).toThrow();
});

it("can encode syntax colliding with Markdown block boundaries and every combination of base marks", () => {
  open();
  const content = [];
  const marks = [
    { type: "link", attrs: { href: path } },
    { type: "bold" },
    { type: "code" },
    { type: "italic" },
    { type: "strike" },
    { type: "underline" },
  ];
  for (let bits = 0; bits < 2 ** marks.length; bits++) {
    content.push({
      type: "paragraph",
      content: [
        {
          type: "text",
          text: "A value",
          marks: marks.filter((_, idx) => bits & (1 << idx)),
        },
      ],
    });
  }
  for (const text of [
    ":::wiki break",
    ':::wiki rich {"type":"heading"}',
    "<img src=x>",
    "  ",
    "[]()",
    "~~~",
    "\\",
    `[asset](<${path}>)`,
    `[x](${path})`,
    "&#x61;",
    "\nnew\nline",
    "𓃰 Café",
    "~~hi~~",
    "++foo++",
    "a\u00a0b",
  ]) {
    content.push({ type: "paragraph", content: [{ type: "text", text }] });
  }
  const source = roundTrip(...content);
  expect(parseWikiLinks(source)).toHaveLength(2 ** (marks.length - 1));
});

it("rejects malformed or oversized attributes even if present in the schema", () => {
  open();
  for (const attrs of [{ alt: 10 }, { title: false }, { src: "mailto:test@example.org" }, { width: -10 }]) {
    const source = ":::wiki rich " + JSON.stringify({ type: "image", attrs: { src: "/image", ...attrs } });
    expect(() => parseWikiMarkdown(editor, source)).toThrow();
  }
});

type Cell = { colspan?: number; rowspan?: number };
function tableSource(rows: Cell[][]) {
  return (
    ":::wiki rich " +
    JSON.stringify({
      type: "table",
      content: rows.map((cells) => ({
        type: "tableRow",
        content: cells.map((attrs) => ({
          type: "tableCell",
          attrs,
          content: [{ type: "paragraph" }],
        })),
      })),
    })
  );
}

it("rejects malformed merged cells before the editor can repair them", () => {
  open();
  for (const rows of [[[{ rowspan: 2 }]], [[{}, {}], [{}]], [[{}, { rowspan: 2 }, {}], [{ colspan: 2 }]]])
    expect(() => parseWikiMarkdown(editor, tableSource(rows))).toThrow();
  const valid = tableSource([[{ rowspan: 2 }, {}], [{}]]);
  expect(parseWikiMarkdown(editor, valid).firstChild?.type.name).toBe("table");
});

it("limits expanded cell counts before allocating a table map", () => {
  open();
  const get = vi.spyOn(TableMap, "get");
  try {
    const rows: Cell[][] = Array.from({ length: 100 }, () => []);
    rows[0] = [{ rowspan: 100, colspan: 1000 }];
    expect(() => parseWikiMarkdown(editor, tableSource(rows))).toThrow();
    expect(get).not.toHaveBeenCalled();
  } finally {
    get.mockRestore();
  }
});

it("requires CommonMark destinations for directive assets so ZIP export sees them", () => {
  open();
  for (const src of [path, "/api/wiki/assets/legacy"]) {
    const image = (url: string) => `:::wiki rich ${JSON.stringify({ type: "image", attrs: { src: url } })}`;
    expect(() => parseWikiMarkdown(editor, image(src))).toThrow();
    const wrapped = image(`[asset](<${src}>)`);
    expect(parseWikiMarkdown(editor, wrapped).firstChild?.attrs.src).toEqual(src);
    expect(parseWikiLinks(wrapped).map((link) => link.href)).toEqual([src]);
  }
});
