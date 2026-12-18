import { inspectWikiSource } from "../../../shared/document/markdown-codec.js";
import { joinWikiSource, splitWikiSource } from "../../../domain/source-body.js";
import type { Node } from "@tiptap/pm/model";
import { serializeWikiMarkdown } from "../../../shared/document/markdown.js";
import { reviewCodec } from "./codec.js";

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
