import { splitWikiSource } from "../../../domain/source-body.js";
import { parseWikiMarkdown } from "../../../shared/document/markdown.js";
import { reviewCodec } from "./codec.js";
import { ChangeSet, simplifyChanges } from "@tiptap/pm/changeset";
import type { Node } from "@tiptap/pm/model";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { changedBlocks, tokens } from "../../../domain/comparison.js";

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
