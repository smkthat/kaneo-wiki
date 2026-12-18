import type { Editor } from "@tiptap/core";

export const pickerEvent = "wiki-media-picker";
export const filesEvent = "wiki-media-files";

export function openMediaPicker(editor: Editor, type = "image") {
  if (editor.isDestroyed || !editor.isEditable) return;
  const value = type === "upload" ? "file" : type === "embed" ? "embedBlock" : type;
  editor.view.dom.dispatchEvent(new CustomEvent(pickerEvent, { detail: value }));
}

export function insertFiles(editor: Editor, files: File[], pos: number) {
  if (editor.isDestroyed || !editor.isEditable || !files.length) return;
  editor.view.dom.dispatchEvent(new CustomEvent(filesEvent, { detail: { files, pos } }));
}
