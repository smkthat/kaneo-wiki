import { inspectWikiSource } from "../editor/markdown-codec.js";
import { joinWikiSource, splitWikiSource } from "../../domain/source-body.js";
import { Editor } from "@tiptap/core";
import { ChangeSet, simplifyChanges } from "@tiptap/pm/changeset";
import type { Node } from "@tiptap/pm/model";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { changedBlocks, tokens } from "../../domain/comparison.js";
import type { ReviewThread } from "../../review.js";
import { createWikiExtensions, parseWikiMarkdown, serializeWikiMarkdown } from "../editor/markdown.js";

export type Member = { id: string; name: string };

// Do not split a potential move. A shared character between removed and
// inserted spans in different blocks is enough to keep the draft atomic.
function independentEdits(before: Node, after: Node, indices: number[]) {
  const removed = new Set<string>();
  const inserted = new Set<string>();
  for (const index of indices) {
    const left = before.child(index),
      right = after.child(index);
    if (
      !left.isTextblock ||
      left.type !== right.type ||
      [left, right].some((node) => !node.textContent.trim() || node.content.content.some((child) => !child.isText))
    )
      return false;
    // Moving a whole block can look like two insertions when the old
    // and new neighbors share a prefix.
    if (indices.some((other) => other !== index && before.child(other).textContent === right.textContent)) return false;
    const old = Array.from(left.textContent);
    const next = Array.from(right.textContent);
    let start = 0,
      endA = old.length,
      endB = next.length;
    while (start < endA && old[start] === next[start]) start++;
    while (endA > start && endB > start && old[endA - 1] === next[endB - 1]) {
      endA--;
      endB--;
    }
    const cut = old.slice(start, endA),
      added = next.slice(start, endB);
    if (cut.some((char) => inserted.has(char)) || added.some((char) => removed.has(char))) return false;
    for (const char of cut) removed.add(char);
    for (const char of added) inserted.add(char);
  }
  return true;
}

export function splitProposals(source: string, content: string) {
  const whole = [content];
  if (source.length + content.length > 190_000) return whole;
  const editor = reviewCodec();
  try {
    const initial = splitWikiSource(source),
      proposed = splitWikiSource(content);
    if (initial.kind === "ambiguous" || proposed.kind === "ambiguous" || initial.prefix !== proposed.prefix)
      return whole;
    const before = inspectWikiSource(editor, initial.body);
    const after = inspectWikiSource(editor, proposed.body);
    if (before.childCount !== after.childCount) return whole;
    const blocks = before.content.content;
    const changed = blocks.flatMap((block, index) => (block.eq(after.child(index)) ? [] : [index]));
    if (changed.length < 2 || changed.length > 20 || !independentEdits(before, after, changed)) return whole;
    // A batch serializes each partial document. Keep the exact source as one
    // proposal when that would change untouched Markdown or line endings.
    if (
      serializeWikiMarkdown(editor, before) !== initial.body ||
      serializeWikiMarkdown(editor, after) !== proposed.body
    )
      return whole;
    // Isolate independent top-level changes. Splitting a list, table or section
    // internally can make a proposal invalid when accepted on its own.
    const proposals = changed.map((index) =>
      joinWikiSource(
        initial.prefix,
        serializeWikiMarkdown(
          editor,
          before.type.create(
            null,
            blocks.map((block, i) => (i === index ? after.child(i) : block)),
          ),
        ),
      ),
    );
    if (new TextEncoder().encode(JSON.stringify(proposals)).length > 3_900_000) return whole;
    return proposals;
  } catch {
    return whole;
  } finally {
    editor.destroy();
  }
}

export function anchorHighlights(
  doc: Node,
  threads: (Pick<ReviewThread, "id" | "mappedAnchor"> & {
    resolvedAt?: string | null;
  })[],
  revision: number,
  active?: string,
) {
  const decorations: Decoration[] = [];
  for (const thread of threads) {
    const anchor = thread.mappedAnchor;
    if (!anchor || thread.resolvedAt || anchor.revision !== revision) continue;
    const { from, to } = anchor;
    if (from < 0 || to <= from || to > doc.content.size) continue;
    const attrs = {
      class: thread.id === active ? "wiki-comment-mark wiki-comment-active" : "wiki-comment-mark",
      "data-wiki-thread": thread.id,
    };
    doc.nodesBetween(from, to, (node, pos) => {
      if (node.isText)
        decorations.push(
          Decoration.inline(Math.max(from, pos), Math.min(to, pos + node.nodeSize), attrs, { thread: thread.id }),
        );
      else if (node.isAtom && pos >= from && pos + node.nodeSize <= to) {
        decorations.push(
          Decoration.node(pos, pos + node.nodeSize, attrs, {
            thread: thread.id,
          }),
        );
        return false;
      }
    });
  }
  return DecorationSet.create(doc, decorations);
}
export function commentAt(set: DecorationSet, pos: number): string[] {
  return Array.from(
    new Set(
      set
        .find(pos, pos)
        .filter((item) => pos < item.to)
        .map((item) => item.spec.thread),
    ),
  );
}
export function queryMention(body: string, to: number) {
  const match = body.slice(0, to).match(/(?:^|\s)@([^\s@[\]]{0,48})$/u);
  return match ? { from: to - match[1].length - 1, to, term: match[1] } : null;
}
export function insertMention(body: string, query: NonNullable<ReturnType<typeof queryMention>>, user: Member) {
  const after = body.slice(query.to);
  const name = user.name.replace(/[[\]\n]/g, " ");
  const prefix = `${body.slice(0, query.from)}@[${name}](user:${user.id})${after ? "" : " "}`;
  return { body: prefix + after, caret: prefix.length };
}
export function mentionParts(body: string, members: Map<string, string>) {
  const parts: (string | { id: string; name?: string })[] = [];
  let last = 0;
  for (const match of body.matchAll(/@\[[^\]\n]*\]\(user:([A-Za-z0-9_-]{1,256})\)/g)) {
    if (last < match.index) parts.push(body.slice(last, match.index));
    const id = match[1];
    parts.push({ id, name: members.get(id) });
    last = match.index + match[0].length;
  }
  if (last < body.length) parts.push(body.slice(last));
  return parts;
}

// All review markup is view-only. A draft can be copied or serialized without
// committing deleted text, and undo only affects content the user typed.
export function proposalMarks(before: Node, after: Node, leafLabel: (type: string) => string) {
  const changes = ChangeSet.create(before, undefined, tokens).addSteps(after, [changedBlocks(before, after)], 0);
  const marks: Decoration[] = [];
  for (const { fromA, toA, fromB, toB } of simplifyChanges(changes.changes, after)) {
    const removed = before.textBetween(fromA, toA, "\n", (node) => node.type.name);
    const inserted = after.textBetween(fromB, toB, "\n", (node) => node.type.name);
    const kind = removed === inserted ? "format" : "inserted";
    if (fromA !== toA && (removed !== inserted || fromB === toB)) {
      marks.push(
        Decoration.widget(
          fromB,
          (view) => {
            const marker = view.dom.ownerDocument.createElement("del");
            marker.className = "wiki-review-removed";
            marker.contentEditable = "false";
            // Only the visual marker uses localized names. Diffing compares node types.
            marker.textContent = before.textBetween(fromA, toA, "\n", (node) => leafLabel(node.type.name)) || "¶";
            return marker;
          },
          { kind: "removed", side: -1, ignoreSelection: true },
        ),
      );
    }
    if (fromB === toB) continue;
    const attrs = {
      class: kind === "format" ? "wiki-review-format" : "wiki-review-inserted",
    };
    after.nodesBetween(fromB, toB, (node, pos) => {
      if (node.isText)
        marks.push(Decoration.inline(Math.max(fromB, pos), Math.min(toB, pos + node.nodeSize), attrs, { kind }));
      else if (pos >= fromB || pos + node.nodeSize <= toB) {
        marks.push(Decoration.node(pos, pos + node.nodeSize, attrs, { kind }));
        return false;
      }
    });
  }
  return DecorationSet.create(after, marks);
}

export function suggestionsWithin(
  rows: { id: string; baseContent: string; content: string }[],
  source: string,
  selection: { from: number; to: number },
) {
  const ids = new Set<string>();
  const editor = reviewCodec();
  try {
    const initial = splitWikiSource(source);
    if (initial.kind === "ambiguous") return ids;
    const before = parseWikiMarkdown(editor, initial.body);
    for (const row of rows) {
      if (row.baseContent !== source) continue;
      const next = splitWikiSource(row.content);
      if (next.kind === "ambiguous" || next.prefix !== initial.prefix) continue;
      const after = parseWikiMarkdown(editor, next.body);
      const changes = ChangeSet.create(before, undefined, tokens).addSteps(
        after,
        [changedBlocks(before, after)],
        0,
      ).changes;
      if (changes.length && changes.every((change) => change.fromA >= selection.from && change.toA <= selection.to))
        ids.add(row.id);
    }
  } catch {
    // Never authorize an ambiguous selection for a batch decision.
    ids.clear();
  } finally {
    editor.destroy();
  }
  return ids;
}

export function reviewCodec() {
  return new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
}
