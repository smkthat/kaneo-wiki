/** Resolve insertion queries and apply a single block edit to a valid editor selection. */
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment } from "@tiptap/pm/model";
import { type EditorState, Selection } from "@tiptap/pm/state";

export function insertionQuery({ selection }: EditorState) {
  const { $from, empty } = selection;
  if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code || $from.parentOffset > 64) return null;
  const prefix = $from.parent.textBetween(0, $from.parentOffset, "\n", "\ufffc");
  if (!/^[\\/][\p{L}\d -]*$/u.test(prefix)) return null;
  return { query: prefix.slice(1), from: $from.start(), to: $from.pos };
}

export type BlockAction = "up" | "down" | "duplicate" | "delete" | "below";

export function activeBlockPosition({ selection }: EditorState) {
  const { $from } = selection;
  return $from.depth ? $from.before(1) : $from.pos;
}

/** Return false without dispatching if the target or the required block type is unavailable. */
export function actOnBlock(editor: Editor, pos: number, action: BlockAction) {
  const { doc, tr, schema } = editor.state;
  if (!editor.isEditable || pos < 0 || pos >= doc.content.size) return false;
  const $pos = doc.resolve(pos);
  const node = $pos.nodeAfter;
  if (!node?.isBlock || $pos.textOffset) return false;
  const parent = $pos.parent;
  const index = $pos.index();
  const end = pos + node.nodeSize;
  let target = pos;
  if (action === "below" || action === "duplicate") {
    const copy = action === "below" ? schema.nodes.paragraph?.create() : node;
    if (!copy || !parent.canReplaceWith(index + 1, index + 1, copy.type)) return false;
    tr.insert(end, copy);
    target = end;
  } else if (action === "delete") {
    if (!parent.canReplace(index, index + 1) && parent !== doc) return false;
    tr.delete(pos, end);
  } else {
    const up = action === "up";
    const other = parent.maybeChild(index + (up ? -1 : 1));
    if (!other) return false;
    const start = up ? pos - other.nodeSize : pos;
    const replacement = Fragment.fromArray(up ? [node, other] : [other, node]);
    const first = up ? index - 1 : index;
    if (!parent.canReplace(first, first + 2, replacement)) return false;
    tr.replaceWith(start, up ? end : end + other.nodeSize, replacement);
    target = up ? start : pos + other.nodeSize;
  }
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(target, tr.doc.content.size))));
  editor.view.dispatch(closeHistory(tr).scrollIntoView());
  editor.view.focus();
  return true;
}
