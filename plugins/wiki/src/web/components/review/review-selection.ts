/** Capture editor ranges for suggestion filters and persisted comment anchors. */
import type { Editor } from "@tiptap/core";
import type { ReviewAnchor } from "../../../shared/review/contracts.js";

type ReviewEditor = Editor | null | undefined;

/** Ignore collapsed selections and editors that have already been destroyed. */
export function selectedRange(editor: ReviewEditor, revision: number) {
  if (!editor || editor.isDestroyed) return;
  const { empty, from, to } = editor.state.selection;
  if (!empty) return { from, to, revision };
}

/** Clip only the quote to 512 UTF-16 units, keeping the complete saved range. */
export function commentAnchor(editor: ReviewEditor, revision: number): ReviewAnchor | undefined {
  const range = selectedRange(editor, revision);
  if (!range || !editor) return;
  const quote = editor.state.doc
    .textBetween(range.from, range.to, "\n")
    .slice(0, 512)
    .replace(/[\uD800-\uDBFF]$/, "");
  return { format: "body-v1", ...range, quote };
}
