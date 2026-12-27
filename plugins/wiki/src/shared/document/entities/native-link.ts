/** Protect CommonMark link labels even when Marked does not recognize their nested brackets. */
import { fromMarkdown } from "mdast-util-from-markdown";
import type { Lexer, Tokens } from "marked";

/** Ignore balanced code spans while locating the label's closing bracket. */
function codeEnd(source: string, start: number) {
  let end = start;
  while (source[end] === "`") end++;
  const width = end - start;
  for (let cursor = end; cursor < source.length; cursor++) {
    if (source[cursor] !== "`") continue;
    let close = cursor;
    while (source[close] === "`") close++;
    if (close - cursor === width) return close - 1;
    cursor = close - 1;
  }
  return end - 1;
}

/** Find a balanced link resource without decoding text or interpreting any entity syntax. */
export function commonMarkLink(source: string, lexer?: Lexer): Tokens.Link | Tokens.Image | undefined {
  if (!/^!?\[/.test(source) || !source.includes("](")) return;
  const start = source.startsWith("!") ? 1 : 0;
  let depth = 1;
  let closing = -1;
  for (let i = start + 1; i < source.length; i++) {
    if (source[i] === "\\") {
      i++;
      continue;
    }
    if (source[i] === "`") {
      i = codeEnd(source, i);
      continue;
    }
    if (source[i] === "[") depth++;
    if (source[i] === "]") {
      depth--;
      if (depth === 0) {
        closing = i;
        break;
      }
    }
  }
  if (closing < 0 || source[closing + 1] !== "(") return;
  depth = 1;
  let quote: string | undefined;
  let angled = false;
  for (let i = closing + 2; i < source.length; i++) {
    if (source[i] === "\\") {
      i++;
      continue;
    }
    if (quote) {
      if (source[i] === quote) quote = undefined;
      continue;
    }
    if (angled) {
      if (source[i] === ">") angled = false;
      continue;
    }
    if (source[i] === "<") {
      angled = true;
      continue;
    }
    if ((source[i] === '"' || source[i] === "'") && /\s/.test(source[i - 1] ?? "")) {
      quote = source[i];
      continue;
    }
    if (source[i] === "(") depth++;
    if (source[i] !== ")" || --depth !== 0) continue;
    const raw = source.slice(0, i + 1);
    const paragraph = fromMarkdown(raw).children[0];
    const node = paragraph?.type === "paragraph" ? paragraph.children[0] : undefined;
    if (!node || (node.type !== "link" && node.type !== "image") || node.position?.end.offset !== raw.length) return;
    const text = source.slice(start + 1, closing);
    return node.type === "link"
      ? { type: "link", raw, text, href: node.url, title: node.title ?? null, tokens: lexer?.inlineTokens(text) ?? [] }
      : {
          type: "image",
          raw,
          text,
          href: node.url,
          title: node.title ?? null,
          tokens: lexer?.inlineTokens(text) ?? [],
        };
  }
}
