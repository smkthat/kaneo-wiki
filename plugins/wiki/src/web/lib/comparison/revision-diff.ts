/** Build text ranges and material differences for side-by-side revision comparison. */
import { splitWikiSource } from "../../../domain/source-body.js";
import { Editor } from "@tiptap/core";
import { ChangeSet, simplifyChanges } from "@tiptap/pm/changeset";
import type { Node, Schema } from "@tiptap/pm/model";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Revision, RevisionMaterials } from "../../../contracts.js";
import { changedBlocks, tokens } from "../../../domain/comparison.js";
import { createWikiExtensions, parseWikiMarkdown } from "../../../shared/document/markdown.js";

export type Part = { text: string; change?: number };
export type ComparisonSide = {
  title: Part[];
  source?: Part[];
  decorations: DecorationSet;
  materials: Map<string, number>;
};
type Range = { from: number; to: number };

const graphemes = new Intl.Segmenter();
function graphemeRange(doc: Node, from: number, to: number): Range {
  if (from === to) return { from, to };
  // The diff operates on UTF-16 code units. A change to a skin tone or a
  // combining character should highlight the entire grapheme on each side.
  function snap(pos: number, end: boolean) {
    const at = doc.resolve(pos);
    if (!at.textOffset) return pos;
    const text = at.parent.child(at.index()).text;
    if (!text) return pos;
    const segment = graphemes.segment(text).containing(at.textOffset);
    if (!segment || segment.index === at.textOffset) return pos;
    return pos - at.textOffset + segment.index + (end ? segment.segment.length : 0);
  }
  return { from: snap(from, false), to: snap(to, true) };
}
function ranges(a: Node, b: Node) {
  const changes = ChangeSet.create(a, undefined, tokens).addSteps(b, [changedBlocks(a, b)], 0).changes;
  return simplifyChanges(changes, b).map((c) => ({
    before: graphemeRange(a, c.fromA, c.toA),
    after: graphemeRange(b, c.fromB, c.toB),
  }));
}

/** Wrap plain text in a paragraph for the document change algorithm. */
function asText(schema: Schema, value: string) {
  return schema.topNodeType.create(null, schema.node("paragraph", null, value ? schema.text(value) : undefined));
}
/** Return both sides in display order with shared change indexes. */
function compareText(schema: Schema, a: string, b: string, changes: string[], label: string) {
  const rows = ranges(asText(schema, a), asText(schema, b)).map((r) => ({
    ...r,
    change: changes.push(label) - 1,
  }));
  function parts(text: string, side: "before" | "after") {
    const result: Part[] = [];
    let cursor = 0;
    for (const row of rows) {
      // Plain text is compared inside a single paragraph.
      const start = Math.max(cursor, row[side].from - 1);
      const end = row[side].to - 1;
      if (cursor < start) result.push({ text: text.slice(cursor, start) });
      if (start < end) result.push({ text: text.slice(start, end), change: row.change });
      cursor = Math.max(cursor, end);
    }
    if (cursor < text.length) result.push({ text: text.slice(cursor) });
    return result;
  }
  return [parts(a, "before"), parts(b, "after")] as const;
}

function highlight(doc: Node, { from, to }: Range, index: number, result: Decoration[]) {
  if (from === to) {
    // Anchor both panes so a pure insertion or deletion can still be located.
    result.push(
      Decoration.widget(from, (view) => {
        const marker = view.dom.ownerDocument.createElement("span");
        marker.dataset.wikiChange = String(index);
        marker.className = "wiki-history-gap";
        marker.setAttribute("aria-hidden", "true");
        return marker;
      }),
    );
    return false;
  }
  const attrs = { "data-wiki-change": String(index) };
  let structure = false;
  doc.nodesBetween(from, to, (node, pos) => {
    const end = pos + node.nodeSize;
    if (node.isText) {
      result.push(Decoration.inline(Math.max(from, pos), Math.min(to, end), attrs));
    } else if (pos >= from || end <= to) {
      structure = true;
      result.push(Decoration.node(pos, end, attrs));
      return false;
    }
  });
  return structure;
}

function compareContent(
  editor: Editor,
  a: string,
  b: string,
  changes: string[],
  before: ComparisonSide,
  after: ComparisonSide,
) {
  if (a === b) return;
  let first: Node | undefined;
  let second: Node | undefined;
  try {
    first = parseWikiMarkdown(editor, a);
    second = parseWikiMarkdown(editor, b);
  } catch {
    // Legacy content can contain unsupported HTML. Show it as plain source.
  }
  if (!first || !second || first.eq(second)) {
    [before.source, after.source] = compareText(editor.schema, a, b, changes, "Markdown");
    return;
  }
  const removed: Decoration[] = [];
  const inserted: Decoration[] = [];
  for (const pair of ranges(first, second)) {
    const left = highlight(first, pair.before, changes.length, removed);
    const right = highlight(second, pair.after, changes.length, inserted);
    const unchanged =
      first.textBetween(pair.before.from, pair.before.to) === second.textBetween(pair.after.from, pair.after.to);
    changes.push(left || right ? "Structure" : unchanged ? "Formatting" : "Text");
  }
  before.decorations = DecorationSet.create(first, removed);
  after.decorations = DecorationSet.create(second, inserted);
}

function materialValues({ taskIds, assets, documents, unavailableTasks }: RevisionMaterials) {
  const values = new Map<string, string>();
  for (const file of assets)
    values.set(`Attachment/${file.id}`, JSON.stringify([file.filename, file.size, file.mimeType]));
  for (const id of taskIds) values.set(`Task link/${id}`, id);
  for (const doc of documents) values.set(`Related document/${doc.id}`, JSON.stringify([doc.title, doc.url]));
  if (unavailableTasks) values.set("Unavailable tasks", String(unavailableTasks));
  return values;
}

function side(): ComparisonSide {
  return { title: [], decorations: DecorationSet.empty, materials: new Map() };
}

/** Compare source or rich text together with the title and any available material snapshots. */
export function compareRevisions(a: Revision, b: Revision, asSource = false) {
  const changes: string[] = [];
  const before = side();
  const after = side();
  const editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  try {
    [before.title, after.title] = compareText(editor.schema, a.title, b.title, changes, "Title");
    const first = splitWikiSource(a.content),
      second = splitWikiSource(b.content);
    if (asSource || first.prefix !== second.prefix || first.kind === "ambiguous" || second.kind === "ambiguous") {
      [before.source, after.source] = compareText(editor.schema, a.content, b.content, changes, "Markdown");
    } else {
      compareContent(editor, first.body, second.body, changes, before, after);
    }
  } finally {
    editor.destroy();
  }
  if (a.materials && b.materials) {
    const left = materialValues(a.materials);
    const right = materialValues(b.materials);
    for (const key of new Set([...left.keys(), ...right.keys()])) {
      if (left.get(key) === right.get(key)) continue;
      const change = changes.push(key.split("/", 1)[0] ?? key) - 1;
      if (left.has(key)) before.materials.set(key, change);
      if (right.has(key)) after.materials.set(key, change);
    }
  }
  return { changes, before, after };
}
