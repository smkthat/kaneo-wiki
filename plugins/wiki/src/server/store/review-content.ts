import { mergeSourceParts } from "../../domain/manual-source.js";
import { splitWikiSource } from "../../domain/source-body.js";
import { readTags } from "../../domain/tags.js";
import { Editor } from "@tiptap/core";
import { type Change, ChangeSet } from "@tiptap/pm/changeset";
import { Slice, type Node, type ResolvedPos } from "@tiptap/pm/model";
import type { WikiPage } from "../../contracts.js";
import { changedBlocks, tokens } from "../../domain/comparison.js";
import type { ReviewAnchor, ReviewSuggestion } from "../../review.js";
import { createWikiExtensions } from "../../web/editor/markdown.js";
import { inspectWikiSource } from "../../web/editor/markdown-codec.js";
import { conflict, invalid } from "./db.js";

let codec: Editor | undefined;
function editor() {
  codec ??= new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  return codec;
}
function documentOf(source: string) {
  try {
    return inspectWikiSource(editor(), source);
  } catch {
    throw invalid("Unsupported Wiki review document");
  }
}

function parts(source: string) {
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

function differences(before: Node, after: Node) {
  return ChangeSet.create(before, undefined, tokens).addSteps(after, [changedBlocks(before, after)], 0).changes;
}

// Map an unmodified span only. Two insertions at the same position conflict.
function shiftFor(changes: readonly Change[], from: number, to: number) {
  let shift = 0;
  for (const { fromA, toA, fromB, toB } of changes) {
    if (toA <= from && (fromA < from || from < to)) shift += toB - fromB - (toA - fromA);
    else if (fromA < to || (from === to && fromA === to && toA === to)) return null;
  }
  return shift;
}

function uniqueBlock(doc: Node, block: Node) {
  let matches = 0;
  doc.forEach((child) => {
    if (child.eq(block)) matches++;
  });
  return matches === 1;
}

function wordsAt(pos: ResolvedPos, to: number) {
  const start = pos.start();
  const text = pos.parent.textBetween(0, pos.parent.content.size, "", "\uFFFC");
  let left = pos.pos;
  let right = to;
  if (left === right) {
    while (left > start && /\s/.test(text[left - start - 1])) left--;
    while (right < pos.end() && /\s/.test(text[right - start])) right++;
  }
  while (left > start && !/\s/.test(text[left - start - 1])) left--;
  while (right < pos.end() && !/\s/.test(text[right - start])) right++;
  return { left, right };
}

// Empty slices compare equal at any cursor. Verify the surrounding words or
// the structural neighbours before applying a mapped edit to a newer head.
function sameTarget(base: Node, head: Node, from: number, to: number, delta: number) {
  const before = base.resolve(from);
  const after = head.resolve(from + delta);
  if (before.depth !== after.depth) return false;
  for (let depth = 1; depth <= before.depth; depth++) {
    if (!before.node(depth).sameMarkup(after.node(depth))) return false;
  }
  if (before.parent.isTextblock && to <= before.end()) {
    if (to + delta > after.end()) return false;
    const { left, right } = wordsAt(before, to);
    const mapped = wordsAt(after, to + delta);
    if (left + delta !== mapped.left || right + delta !== mapped.right) return false;
    const value = base.textBetween(left, right, "", "\uFFFC");
    if (value) {
      return (
        contextOffset(base, head, left, right, before.start(), before.end()) === delta &&
        base.slice(left, right).eq(head.slice(left + delta, right + delta))
      );
    }
  }
  const neighbours = [base.childAfter(from), base.childBefore(to)];
  return neighbours.every(
    ({ node, offset }) =>
      !node || (head.nodeAt(offset + delta)?.eq(node) && uniqueBlock(base, node) && uniqueBlock(head, node)),
  );
}

type Proposal = Pick<ReviewSuggestion, "content" | "baseContent">;
export function mergeSuggestions(content: string, proposals: Proposal[]) {
  for (const proposal of proposals) {
    const base = parts(proposal.baseContent),
      next = parts(proposal.content),
      head = parts(content);
    const body = next.body === base.body ? head.body : mergeBody(head.body, base.body, next.body);
    const merged = mergeSourceParts(base, head, next, body);
    if (merged === null) throw conflict("Wiki metadata conflict");
    content = merged;
  }
  return content;
}
const contextRadius = 24;

// If the full context changed, walk its maximal surviving windows. Adding a
// character on the left can only shorten the matching right side.
function contextOffset(base: string | Node, head: string | Node, from: number, to: number, start: number, end: number) {
  const min = Math.max(start, from - contextRadius);
  let right = Math.min(end, to + contextRadius);
  const span = (left: number) =>
    typeof base === "string" ? base.slice(left, right) : base.textBetween(left, right, "", "\uFFFC");

  const full = span(min);
  const complete = matches(head, full);
  if (complete.length) return complete.length === 1 && uniqueMatch(base, full) === min ? complete[0] - min : null;

  let offset: number | null = null;
  for (let left = from; left >= min; left--) {
    while (right >= to) {
      const value = span(left);
      if (!value) break;
      const positions = matches(head, value);
      if (positions.length) {
        if (positions.length === 1 && uniqueMatch(base, value) === left) {
          const candidate = positions[0] - left;
          if (offset !== null && offset !== candidate) return null;
          offset = candidate;
        }
        break;
      }
      right--;
    }
    if (right < to) break;
  }
  return offset;
}

// Map the exact Markdown edit onto unchanged source and verify the resulting tree below.
function mergeSourceRange(base: string, head: string, next: string) {
  let from = 0,
    to = base.length,
    end = next.length;
  while (from < to && from < end && base[from] === next[from]) from++;
  while (to > from && end > from && base[to - 1] === next[end - 1]) {
    to--;
    end--;
  }
  const offset = head.startsWith(base.slice(0, to))
    ? 0
    : head.endsWith(base.slice(from))
      ? head.length - base.length
      : contextOffset(base, head, from, to, 0, base.length);
  if (offset === null) throw new Error();
  return head.slice(0, from + offset) + next.slice(from, end) + head.slice(to + offset);
}

function mergeBody(content: string, original: string, proposed: string) {
  try {
    const next = documentOf(proposed);
    if (content === original || content === proposed) return proposed;
    const head = documentOf(content);
    const base = documentOf(original);
    // If only the Markdown spelling differs, keep the published body.
    if (head.eq(next) || base.eq(next)) return content;
    const start = base.content.findDiffStart(next.content);
    const end = base.content.findDiffEnd(next.content);
    if (start === null || !end) throw new Error();
    // The two diff scans may pass each other in repeated text.
    const overlap = Math.max(0, start - end.a, start - end.b);
    const to = end.a + overlap;
    // Only count a previously applied edit in the same unique paragraph.
    const target = next.resolve(start);
    const index = target.index(0);
    if (
      target.depth === 1 &&
      target.parent.isTextblock &&
      end.b + overlap <= target.end() &&
      base.childCount === next.childCount &&
      (head.childCount === base.childCount || next.content.content.every((node, i) => head.maybeChild(i)?.eq(node))) &&
      head.child(index).eq(target.parent) &&
      !head.content.content.some((node) => node.eq(base.child(index))) &&
      uniqueBlock(head, target.parent) &&
      uniqueBlock(next, target.parent)
    )
      return content;

    const delta = shiftFor(differences(base, head), start, to);
    if (
      delta === null ||
      !base.slice(start, to).eq(head.slice(start + delta, to + delta)) ||
      !sameTarget(base, head, start, to, delta)
    )
      throw new Error();
    const change = next.slice(start, end.b + overlap);
    if (!base.replace(start, to, change).eq(next)) throw new Error();
    const merged = mergeSourceRange(original, content, proposed);
    if (!documentOf(merged).eq(head.replace(start + delta, to + delta, change))) throw new Error();
    return merged;
  } catch {
    throw conflict("The proposed changes conflict with the current document");
  }
}

function quote(doc: Node, from: number, to: number) {
  return doc
    .textBetween(from, to, "\n")
    .slice(0, 512)
    .replace(/[\uD800-\uDBFF]$/, "");
}

export function canonicalAnchor(content: string, anchor: ReviewAnchor) {
  const doc = documentOf(anchor.format === "body-v1" ? parts(content).body : content);
  if (anchor.from >= anchor.to || anchor.to > doc.content.size) throw invalid("Invalid discussion range");
  return { ...anchor, quote: quote(doc, anchor.from, anchor.to) };
}

// Only fall back to a text search for complete, unique inline quotes, e.g.
// a moved paragraph. ProseMirror positions also count atom and block boundaries.
function matches(doc: Node | string, value: string) {
  const positions: number[] = [];
  function scan(text: string, offset: number) {
    let start = text.indexOf(value);
    while (start >= 0 && positions.length < 2) {
      positions.push(offset + start);
      start = text.indexOf(value, start + 1);
    }
  }
  if (!value) return positions;
  if (typeof doc === "string") scan(doc, 0);
  else
    doc.descendants((node, pos) => {
      if (positions.length > 1) return false;
      if (!node.isTextblock) return;
      scan(node.textBetween(0, node.content.size, "", "\uFFFC"), pos + 1);
      return false;
    });
  return positions;
}

function uniqueMatch(doc: Node | string, value: string) {
  const positions = matches(doc, value);
  return positions.length === 1 ? positions[0] : null;
}

function findQuote(before: Node, head: Node, { from, to, quote: value }: Omit<ReviewAnchor, "revision">) {
  const match = uniqueMatch(head, value);
  if (match !== null && uniqueMatch(before, value) === from) return match;
  // A repeated word needs a unique context on both sides of the edit.
  const start = before.resolve(from);
  if (!start.parent.isTextblock || to > start.end()) return null;
  const left = Math.max(start.start(), from - contextRadius);
  const context = before.textBetween(left, Math.min(start.end(), to + contextRadius), "", "\uFFFC");
  if (context === value || uniqueMatch(before, context) !== left) return null;
  const pos = uniqueMatch(head, context);
  return pos === null ? null : pos + from - left;
}

export function resolveAnchors(page: Pick<WikiPage, "content" | "revision">) {
  const history = new Map<number, { doc: Node; changes?: readonly Change[] }>();
  let head: Node | undefined;
  return (anchor: ReviewAnchor | null, source: string | null): ReviewAnchor | null => {
    if (!anchor || source === null) return null;

    try {
      const boundary = splitWikiSource(source);
      if (!anchor.format && boundary.kind === "plain" && boundary.prefix) {
        const legacy = documentOf(source);
        const body = documentOf(boundary.body);
        if (anchor.to > legacy.content.size || quote(legacy, anchor.from, anchor.to) !== anchor.quote) return null;
        // A plain BOM may be the first text character inside a paragraph.
        // Remove it only when the rest of the original tree matches exactly.
        const at = legacy.content.findDiffStart(body.content);
        let shift = at === null ? 0 : 1;
        if (
          at !== null &&
          (anchor.from <= at ||
            legacy.textBetween(at, at + 1) !== "\uFEFF" ||
            !legacy.replace(at, at + 1, Slice.empty).eq(body))
        ) {
          // A BOM can change the first block's syntax. Trust only a unique quote in an identical block.
          const { quote: value, from, to } = anchor;
          if (!value || value.length !== to - from || uniqueMatch(legacy, value) !== from) return null;
          const mapped = uniqueMatch(body, value);
          if (mapped === null) return null;
          const oldBlock = legacy.childAfter(from),
            newBlock = body.childAfter(mapped);
          if (
            !newBlock.node ||
            !oldBlock.node?.eq(newBlock.node) ||
            from - oldBlock.offset !== mapped - newBlock.offset
          )
            return null;
          shift = from - mapped;
        }
        anchor = {
          ...anchor,
          format: "body-v1",
          from: anchor.from - shift,
          to: anchor.to - shift,
        };
      } else if (!anchor.format && boundary.kind === "header") {
        const legacy = documentOf(source),
          body = documentOf(boundary.body);
        const delta = legacy.content.size - body.content.size;
        if (
          delta < 0 ||
          anchor.from < delta ||
          anchor.to > legacy.content.size ||
          !legacy.content.cut(delta).eq(body.content) ||
          quote(legacy, anchor.from, anchor.to) !== anchor.quote
        )
          return null;
        const block = body.childAfter(anchor.from - delta).node;
        if (!block || !uniqueBlock(body, block)) return null;
        anchor = {
          ...anchor,
          format: "body-v1",
          from: anchor.from - delta,
          to: anchor.to - delta,
        };
      }
      const headParts = splitWikiSource(page.content);
      head ??= documentOf(headParts.kind === "ambiguous" ? page.content : headParts.body);
      let state = history.get(anchor.revision);
      if (!state) {
        const doc = documentOf(boundary.kind === "ambiguous" ? source : boundary.body);
        state = { doc };
        history.set(anchor.revision, state);
      }
      const { from, to, quote: value } = anchor;
      if (from < 0 || from >= to || to > state.doc.content.size || quote(state.doc, from, to) !== value) return null;
      if (source === page.content || (anchor.format === "body-v1" && head.eq(state.doc)))
        return { ...anchor, revision: page.revision };
      if (value && value.length === to - from && !value.includes("\n")) {
        const at = findQuote(state.doc, head, anchor);
        if (at !== null && state.doc.slice(from, to).eq(head.slice(at, at + value.length)))
          return {
            ...anchor,
            revision: page.revision,
            from: at,
            to: at + value.length,
            quote: value,
          };
        return null;
      }
      state.changes ??= differences(state.doc, head);
      const delta = shiftFor(state.changes, from, to);
      if (delta === null || !state.doc.slice(from, to).eq(head.slice(from + delta, to + delta))) return null;
      return {
        ...anchor,
        revision: page.revision,
        from: from + delta,
        to: to + delta,
      };
    } catch {
      return null;
    }
  };
}
