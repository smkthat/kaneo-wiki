/** Canonical C productions for the shared Markdown manager. */
import type { MarkdownToken, MarkdownTokenizer } from "@tiptap/core";
import { requireValid } from "../wiki-directive.js";
import { readEntity } from "./schema.js";
import { commonMarkLink } from "./native-link.js";

const kind = "(user|task|page|project)";
const id = "([A-Za-z0-9_-]{1,256})";
const inline = new RegExp(`^(?:@\\[${kind}:${id}\\]|\\[\\[${kind}:${id}\\]\\])`);
const card = new RegExp(`^ {0,3}!\\[\\[${kind}:${id}\\]\\](?:\\{#${id}\\})?[\\t ]*(?:\\n(?=\\n|$)|$)`);
const literalCard = new RegExp(`^!\\[\\[${kind}:${id}\\]\\](?:\\{#[^}]*\\})?`);
const reservedCard = new RegExp(
  `^ {0,3}!\\[\\[${kind}:${id}\\]\\](?:\\{#[^}\\n]*(?:\\}[\\t ]*)?|[\\t ]*)(?:\\n(?=\\n|$)|$)`,
);
const target = new RegExp(`^wiki:${kind}/${id}$`);

/** Validate a token's target before it can become an editor reference. */
export function tokenEntity(token: MarkdownToken) {
  const reference = readEntity(token);
  requireValid(reference);
  return reference;
}

/** Recognize explicit inline atoms; malformed known productions remain source-only. */
export const inlineTokenizer = {
  name: "wikiEntityInline",
  level: "inline",
  start: (source) => source.search(/@\[|\[\[/),
  tokenize(source) {
    const literal = literalCard.exec(source);
    if (literal) return { type: "text", raw: literal[0], text: literal[0] };
    const match = inline.exec(source);
    if (!match) {
      requireValid(!/^(?:@\[|\[\[)(?:user|task|page|project):/.test(source));
      return;
    }
    if (match[1] && commonMarkLink(source.slice(1))) return;
    const entityKind = match[1] ?? match[3];
    requireValid(!match[1] || entityKind === "user");
    return {
      type: match[1] ? "wikiEntityMention" : "wikiEntityInline",
      raw: match[0],
      kind: entityKind,
      id: match[2] ?? match[4],
    };
  },
} satisfies MarkdownTokenizer;

/** Recognize a card only in its own block, retaining an existing stable anchor. */
export const cardTokenizer = {
  name: "wikiEntityCard",
  level: "block",
  // Cards do not interrupt paragraphs. Marked invokes start hints on a sliced
  // source, where even an anchored hint can expose an inline/escaped opener.
  start: () => -1,
  tokenize(source) {
    const match = card.exec(source);
    if (!match) {
      requireValid(!reservedCard.test(source));
      return;
    }
    return { type: "wikiEntityCard", raw: match[0], kind: match[1], id: match[2], blockId: match[3] ?? null };
  },
} satisfies MarkdownTokenizer;

/** Keep a card-like construct inside prose literal rather than binding its inner brackets. */
export const literalCardTokenizer = {
  name: "wikiLiteralCard",
  level: "inline",
  start: (source) => source.search(/\\?!\[\[/),
  tokenize(source) {
    const escaped = source.startsWith("\\![[");
    const match = literalCard.exec(escaped ? source.slice(1) : source);
    return match ? { type: "text", raw: (escaped ? "\\" : "") + match[0], text: match[0] } : undefined;
  },
} satisfies MarkdownTokenizer;

/** Reserved link targets carry only a kind and ID, never a title, query or resolved fields. */
export function linkEntity(href: string) {
  const match = target.exec(href);
  requireValid(match);
  const entity = readEntity({ kind: match[1], id: match[2] });
  requireValid(entity);
  return entity;
}

/** Text links support nested text marks but never nested references, media or raw HTML. */
export function validEntityLabel(tokens: MarkdownToken[]): boolean {
  return (
    tokens.length > 0 &&
    tokens.every(
      (token) =>
        typeof token.type === "string" &&
        ["text", "escape", "codespan", "strong", "em", "del"].includes(token.type) &&
        (!token.tokens || validEntityLabel(token.tokens)),
    )
  );
}
