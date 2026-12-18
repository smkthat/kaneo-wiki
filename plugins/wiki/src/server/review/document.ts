import { splitWikiSource } from "../../domain/source-body.js";
import { readTags } from "../../domain/tags.js";
import { Editor } from "@tiptap/core";
import { createWikiExtensions } from "../../shared/document/markdown.js";
import { inspectWikiSource } from "../../shared/document/markdown-codec.js";
import { invalid } from "../store/db.js";

let codec: Editor | undefined;
function editor() {
  codec ??= new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  return codec;
}
export function documentOf(source: string) {
  try {
    return inspectWikiSource(editor(), source);
  } catch {
    throw invalid("Unsupported Wiki review document");
  }
}

export function parts(source: string) {
  const split = splitWikiSource(source);
  if (split.kind === "ambiguous") throw invalid("wiki_tags_source_required");
  return split;
}

export function validateProposals(base: string, contents: string[]) {
  const initial = parts(base);
  const original = documentOf(initial.body);
  if (
    contents.some((content) => {
      const next = parts(content);
      try {
        readTags(content);
      } catch {
        throw invalid("wiki_tags_source_required");
      }
      const tree = documentOf(next.body);
      return initial.prefix === next.prefix && original.eq(tree);
    })
  )
    throw invalid("No changes to review");
}
