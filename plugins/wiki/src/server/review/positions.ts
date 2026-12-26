/** Locate unchanged ranges across document revisions. */
import { type Change, ChangeSet } from "@tiptap/pm/changeset";
import type { Node } from "@tiptap/pm/model";
import { changedBlocks, tokens } from "../../domain/comparison.js";

export function differences(before: Node, after: Node) {
  return ChangeSet.create(before, undefined, tokens).addSteps(after, [changedBlocks(before, after)], 0).changes;
}

// Map an unmodified span only. Two insertions at the same position conflict.
export function shiftFor(changes: readonly Change[], from: number, to: number) {
  let shift = 0;
  for (const { fromA, toA, fromB, toB } of changes) {
    if (toA <= from && (fromA < from || from < to)) shift += toB - fromB - (toA - fromA);
    else if (fromA < to || (from === to && fromA === to && toA === to)) return null;
  }
  return shift;
}

export function uniqueBlock(doc: Node, block: Node) {
  let matches = 0;
  doc.forEach((child) => {
    if (child.eq(block)) matches++;
  });
  return matches === 1;
}

export const contextRadius = 24;

/** Find a consistent shift from the full context or its maximal surviving windows. */
export function contextOffset(
  base: string | Node,
  head: string | Node,
  from: number,
  to: number,
  start: number,
  end: number,
) {
  const min = Math.max(start, from - contextRadius);
  let right = Math.min(end, to + contextRadius);
  const span = (left: number) =>
    typeof base === "string" ? base.slice(left, right) : base.textBetween(left, right, "", "\uFFFC");

  const full = span(min);
  const complete = matches(head, full);
  if (complete[0] !== undefined)
    return complete.length === 1 && uniqueMatch(base, full) === min ? complete[0] - min : null;

  let offset: number | null = null;
  for (let left = from; left >= min; left--) {
    while (right >= to) {
      const value = span(left);
      if (!value) break;
      const positions = matches(head, value);
      if (positions[0] !== undefined) {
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

/** Return the only occurrence, including offset zero, or null for missing or ambiguous text. */
export function uniqueMatch(doc: Node | string, value: string) {
  const positions = matches(doc, value);
  return positions.length === 1 ? (positions[0] ?? null) : null;
}
