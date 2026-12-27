import { Slice } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { checkWikiDocument, checkWikiShape, requireValid } from "../../../shared/document/wiki-directive.js";

const format = "application/x-kaneo-wiki+json";

export function copySelection(view: EditorView, event: ClipboardEvent) {
  const { selection, tr } = view.state;
  if (!event.clipboardData || selection.empty) return false;
  const slice = selection.content();
  const { dom, text } = view.serializeForClipboard(slice);
  event.clipboardData.clearData();
  event.clipboardData.setData("text/plain", text);
  event.clipboardData.setData("text/html", dom.innerHTML);
  event.clipboardData.setData(format, JSON.stringify(slice.toJSON()));
  event.preventDefault();
  if (event.type === "cut" && view.editable) view.dispatch(tr.deleteSelection().scrollIntoView());
  return true;
}

export function pasteSelection(view: EditorView, event: ClipboardEvent) {
  if (!view.editable || event.clipboardData?.files?.length) return false;
  event.preventDefault();
  const data = event.clipboardData?.getData(format);
  // Check the final document before rendering any nodes from another clipboard.
  if (data && data.length <= 1_000_000) {
    try {
      const value: unknown = JSON.parse(data);
      requireValid(value && typeof value === "object" && !Array.isArray(value));
      const raw = value as Record<string, unknown>;
      requireValid(Object.keys(raw).every((key) => ["content", "openStart", "openEnd"].includes(key)));
      requireValid(Array.isArray(raw.content));
      for (const key of ["openStart", "openEnd"])
        requireValid(
          raw[key] === undefined || (Number.isInteger(raw[key]) && Number(raw[key]) >= 0 && Number(raw[key]) <= 100),
        );
      for (const node of raw.content) checkWikiShape(view.state.schema, node, 0, false, false);
      const slice = Slice.fromJSON(view.state.schema, raw);
      if (slice.size > 0 && slice.openStart <= 100 && slice.openEnd <= 100) {
        const tr = view.state.tr.replaceSelection(slice);
        checkWikiDocument(tr.doc);
        view.dispatch(tr.setMeta("paste", true).setMeta("uiEvent", "paste").scrollIntoView());
        return true;
      }
    } catch {
      // Unknown or unsafe content can still be pasted as plain text.
    }
  }
  const text = event.clipboardData?.getData("text/plain");
  if (text) view.pasteText(text);
  return true;
}
