/** Build review highlights only for trustworthy ranges in the current document. */
import type { Node } from "@tiptap/pm/model";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { ReviewThread } from "../../../shared/review/contracts.js";

/** Highlight only current, unresolved targets with a verified coordinate origin. */
export function anchorHighlights(
  doc: Node,
  threads: (Pick<ReviewThread, "id" | "mappedAnchor"> & {
    resolvedAt?: string | null;
    anchorStatus?: ReviewThread["anchorStatus"];
  })[],
  revision: number,
  active?: string,
) {
  const decorations: Decoration[] = [];
  for (const thread of threads) {
    const anchor = thread.mappedAnchor;
    if (!anchor || thread.anchorStatus === "ambiguous" || thread.resolvedAt || anchor.revision !== revision) continue;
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
