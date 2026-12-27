/** Validate stored discussion ranges and map only exact targets between canonical revisions. */
import { splitWikiSource } from "../../domain/source-body.js";
import type { Change } from "@tiptap/pm/changeset";
import { Slice, type Node } from "@tiptap/pm/model";
import type { WikiPage } from "../../contracts.js";
import type { ReviewAnchor } from "../../shared/review/contracts.js";
import { invalid } from "../store/db.js";
import { documentOf, parts } from "./document.js";
import { contextRadius, differences, shiftFor, uniqueBlock, uniqueMatch } from "./positions.js";

/** Limit stored quotes to the same UTF-16 boundary in every coordinate model. */
function quote(doc: Node, from: number, to: number) {
  return doc
    .textBetween(from, to, "\n")
    .slice(0, 512)
    .replace(/[\uD800-\uDBFF]$/, "");
}

/** Verify the exact stored range in a reconstructed coordinate model without guessing its origin. */
export function matchesAnchor(doc: Node, { from, to, quote: value }: ReviewAnchor) {
  return from >= 0 && from < to && to <= doc.content.size && quote(doc, from, to) === value;
}

export function canonicalAnchor(content: string, anchor: ReviewAnchor) {
  const doc = documentOf(anchor.format === "body-v1" ? parts(content).body : content);
  if (anchor.from >= anchor.to || anchor.to > doc.content.size) throw invalid("Invalid discussion range");
  return { ...anchor, quote: quote(doc, anchor.from, anchor.to) };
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

/** Map validated ranges; explicit maintenance may supply the original model reconstructed outside runtime parsing. */
export function resolveAnchors(page: Pick<WikiPage, "content" | "revision">, originalDocument?: Node) {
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
        const doc = originalDocument
          ? head.type.schema.nodeFromJSON(originalDocument.toJSON())
          : documentOf(boundary.kind === "ambiguous" ? source : boundary.body);
        state = { doc };
        history.set(anchor.revision, state);
      }
      const { from, to, quote: value } = anchor;
      if (!matchesAnchor(state.doc, anchor)) return null;
      if (head.eq(state.doc)) return { ...anchor, revision: page.revision };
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
