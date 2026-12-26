/** Merge non-conflicting proposals against the current source. */
import { mergeSourceParts } from "../../domain/manual-source.js";
import type { Node, ResolvedPos } from "@tiptap/pm/model";
import type { ReviewSuggestion } from "../../shared/review/contracts.js";
import { conflict } from "../store/db.js";
import { documentOf, parts } from "./document.js";
import { contextOffset, differences, shiftFor, uniqueBlock } from "./positions.js";

/** Expand a change to the surrounding word boundaries within its parent. */
function wordsAt(pos: ResolvedPos, to: number) {
  const start = pos.start();
  const text = pos.parent.textBetween(0, pos.parent.content.size, "", "\uFFFC");
  let left = pos.pos;
  let right = to;
  if (left === right) {
    while (left > start && /\s/.test(text.charAt(left - start - 1))) left--;
    while (right < pos.end() && /\s/.test(text.charAt(right - start))) right++;
  }
  while (left > start && !/\s/.test(text.charAt(left - start - 1))) left--;
  while (right < pos.end() && !/\s/.test(text.charAt(right - start))) right++;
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
