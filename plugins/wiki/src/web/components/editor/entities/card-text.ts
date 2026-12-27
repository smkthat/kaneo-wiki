/** Derive readable card fields without interpreting rich text children as new Markdown source. */
import { Lexer, Marked, type Token } from "marked";
import type { CustomField } from "../../../../card-preferences.js";
import {
  cardTokenizer,
  inlineTokenizer,
  literalCardTokenizer,
} from "../../../../shared/document/entities/markdown-syntax.js";
import { commonMarkLink } from "../../../../shared/document/entities/native-link.js";

const nativeLexer = new Lexer({ gfm: true, breaks: true });
const lexer = new Marked({ gfm: true, breaks: true }).use({
  extensions: [
    {
      name: "wikiExcerptLiteral",
      level: "block",
      start: () => -1,
      tokenizer(source) {
        const match = /^:::wiki\b([^\n]*)(?:\n|$)/.exec(source);
        if (!match) return;
        let text = "";
        try {
          const current = /^ rich\s+(.+)$/.exec(match[1] ?? "");
          if (current?.[1]) text = directiveText(JSON.parse(current[1]));
        } catch {
          // Partial or malformed directives never expose their serialized fields.
        }
        return { type: "wikiExcerptLiteral", raw: match[0], text };
      },
    },
    {
      name: cardTokenizer.name,
      level: "block",
      start: cardTokenizer.start,
      tokenizer: (source) => cardTokenizer.tokenize(source) ?? undefined,
    },
    {
      name: inlineTokenizer.name,
      level: "inline",
      start: inlineTokenizer.start,
      tokenizer: (source) => inlineTokenizer.tokenize(source) ?? undefined,
    },
    {
      name: literalCardTokenizer.name,
      level: "inline",
      start: literalCardTokenizer.start,
      tokenizer: (source) => literalCardTokenizer.tokenize(source) ?? undefined,
    },
    {
      name: "wikiExcerptNativeLink",
      level: "inline",
      start: (source) => source.search(/!?\[/),
      tokenizer: (source) => commonMarkLink(source, nativeLexer),
    },
  ],
});

/** Read only literal text children; fallback attributes, marks and serialized metadata stay hidden. */
function directiveText(node: unknown, depth = 0): string {
  if (!node || typeof node !== "object" || depth > 100) return "";
  if ("type" in node && node.type === "text" && "text" in node && typeof node.text === "string") return node.text;
  if (!("content" in node) || !Array.isArray(node.content)) return "";
  return node.content.map((child) => directiveText(child, depth + 1)).join(" ");
}

/** Read ordinary Markdown tokens and opaque rich literals without retokenizing the latter. */
function tokenText(token: Token): string {
  switch (token.type) {
    case "wikiExcerptLiteral":
      return "text" in token && typeof token.text === "string" ? token.text : "";
    case "image":
    case "html":
    case "code":
      return "";
    case "list":
      return token.items.map(tokenText).join(" ");
    case "list_item":
      return /^\[[ xX]\]$/.test(token.text) ? "" : (token.tokens ?? []).map(tokenText).join("");
    case "table":
      return [token.header, ...token.rows]
        .flat()
        .map((cell) => cell.tokens.map(tokenText).join(""))
        .join(" ");
    case "space":
    case "br":
      return " ";
  }
  if ("tokens" in token && token.tokens) return token.tokens.map(tokenText).join("");
  return token.type === "text" || token.type === "codespan" || token.type === "escape" ? token.text : "";
}

/** Bound excerpt input and retain rich text as opaque block tokens inside the normal fence-aware lexer. */
export function cardExcerpt(source: string) {
  const markdown = source.slice(0, 32 * 1024).replace(/^\s*:::wiki\b.*$/gm, (line) => `\n${line.trimStart()}\n`);
  try {
    return lexer.lexer(markdown).map(tokenText).join(" ").replace(/\s+/g, " ").trim().slice(0, 640);
  } catch {
    // Excerpts are optional. Never use the raw source as a fallback.
    return "";
  }
}

export function checklistProgress(description: string, deferred = false) {
  // Match the pilot board budget and fence rules. Truncating would lie about totals.
  if (deferred || !description || description.length > 64 * 1024) return null;
  let completed = 0;
  let total = 0;
  let fence = "";
  for (const line of description.split(/\r?\n/)) {
    const text = line.replace(/^\s*(?:>\s*)*/, "");
    const marker = text.match(/^(`{3,}|~{3,})/)?.[0];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence) && !text.slice(marker.length).trim()) fence = "";
      continue;
    }
    if (fence) continue;
    const item = text.match(/^(?:[-+*]|\d{1,9}[.)])\s+\[([ xX])\](?:\s|$)/);
    if (!item) continue;
    total++;
    if (item[1] !== " ") completed++;
  }
  return total ? { completed, total } : null;
}

export function cardDate(value: string, locale: string, year = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: year ? "numeric" : undefined,
    // ISO calendar dates parse at UTC midnight. Timestamps follow Kaneo's local day.
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(value) ? "UTC" : undefined,
  }).format(date);
}

function multiValues(value: string) {
  try {
    const result: unknown = JSON.parse(value);
    return Array.isArray(result) ? result.map(String) : [];
  } catch {
    return value
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  }
}

export function customDisplay(field: CustomField, raw: string, locale: string, expanded = false) {
  const value = raw.trim();
  if (!value) return null;
  switch (field.type) {
    case "boolean":
      return value === "true" ? field.name : null;
    case "date":
      return cardDate(value, locale, expanded) ?? value;
    case "multiselect": {
      const choices = multiValues(value);
      if (!choices.length) return null;
      if (expanded || choices.length <= 2) return choices.join(", ");
      return `${choices.slice(0, 2).join(", ")} +${choices.length - 2}`;
    }
    case "text":
    case "number":
    case "dropdown":
      return value;
    default:
      return null;
  }
}
