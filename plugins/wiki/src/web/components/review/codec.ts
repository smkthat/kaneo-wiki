import { Editor } from "@tiptap/core";
import { createWikiExtensions } from "../../../shared/document/markdown.js";

export function reviewCodec() {
  return new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
}
