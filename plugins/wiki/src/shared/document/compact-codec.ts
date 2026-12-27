/** Isolated canonical C Markdown registry without a legacy grammar or global parser mutation. */
import { Extension, type Editor, type Mark, type Node as ExtensionNode, type MarkdownToken } from "@tiptap/core";
import { MarkdownManager } from "@tiptap/markdown";
import { Lexer, Marked, Tokenizer, type marked } from "marked";
import {
  cardTokenizer,
  inlineTokenizer,
  linkEntity,
  literalCardTokenizer,
  tokenEntity,
  validEntityLabel,
} from "./entities/markdown-syntax.js";
import { readEntity } from "./entities/schema.js";
import { requireValid } from "./wiki-directive.js";
import { isSafeWikiHref } from "./wiki-href.js";
import { commonMarkLink } from "./entities/native-link.js";

const managers = new WeakMap<Editor, MarkdownManager>();

/** Protect native link/image boundaries before the custom bracket tokens can split their labels. */
function nativeLinkGuard(editor: Editor) {
  requireValid(editor.markdown);
  const tokenizer = new Tokenizer();
  const lexer = new Lexer({ ...editor.markdown.instance.defaults, tokenizer });
  tokenizer.lexer = lexer;
  return Extension.create({
    name: "wikiNativeLinkGuard",
    priority: 1,
    markdownTokenizer: {
      name: "wikiNativeLinkGuard",
      level: "inline",
      start: (source) => source.search(/!?\[/),
      tokenize(source) {
        const token = tokenizer.link(source) ?? commonMarkLink(source, lexer);
        if (!token) return;
        if (token.type === "link" && token.href.startsWith("wiki:")) {
          requireValid(!token.title && validEntityLabel(token.tokens) && token.text.trim());
          return { ...token, type: "wikiEntityLink", ...linkEntity(token.href) };
        }
        requireValid(isSafeWikiHref(token.href));
        return token;
      },
    },
  });
}

/** Reuse the pinned native handlers while adding C productions only to a private manager. */
export function compactManager(editor: Editor) {
  const cached = managers.get(editor);
  if (cached) return cached;
  const extensions = editor.extensionManager.extensions
    .filter((extension) => extension.type !== "extension")
    .map((extension) => {
      if (["wikiEntityInline", "wikiEntityMention", "wikiEntityCard"].includes(extension.name)) {
        return (extension as ExtensionNode).extend({
          ...(extension.name === "wikiEntityInline" ? { markdownTokenizer: inlineTokenizer } : {}),
          ...(extension.name === "wikiEntityCard" ? { markdownTokenizer: cardTokenizer } : {}),
          parseMarkdown: (token) => ({
            type: token.type,
            attrs: {
              ...tokenEntity(token),
              ...(token.type === "wikiEntityCard" ? { blockId: token.blockId ?? null } : {}),
            },
          }),
          renderMarkdown(node) {
            const entity = readEntity(node.attrs ?? {});
            requireValid(entity);
            const ref = `${entity.kind}:${entity.id}`;
            if (extension.name === "wikiEntityMention") {
              requireValid(entity.kind === "user");
              return `@[${ref}]`;
            }
            if (extension.name === "wikiEntityCard") {
              const anchor: unknown = node.attrs?.blockId;
              requireValid(anchor == null || (typeof anchor === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(anchor)));
              return `![[${ref}]]${anchor ? `{#${anchor}}` : ""}`;
            }
            return `[[${ref}]]`;
          },
        });
      }
      if (extension.name === "wikiEntityLink")
        return (extension as Mark).extend({
          parseMarkdown: (token, helpers) =>
            helpers.applyMark("wikiEntityLink", helpers.parseInline(token.tokens ?? []), tokenEntity(token)),
          renderMarkdown: (node, helpers) => {
            const entity = readEntity(node.attrs ?? {});
            requireValid(entity);
            return `[${helpers.renderChildren(node.content ?? [])}](wiki:${entity.kind}/${entity.id})`;
          },
        });
      return extension;
    });
  const manager = new MarkdownManager({
    extensions: [
      ...extensions,
      Extension.create({ name: "wikiLiteralCard", markdownTokenizer: literalCardTokenizer }),
      nativeLinkGuard(editor),
    ],
    // The pinned manager declares the callable singleton type but uses the documented instance methods only.
    marked: new Marked() as unknown as typeof marked,
    markedOptions: { gfm: true, breaks: true },
  });
  managers.set(editor, manager);
  return manager;
}

/** Validate native destinations and reject HTML before the editor can normalize them. */
export function inspectCompactTokens(editor: Editor, source: string) {
  const manager = compactManager(editor);
  const tokens = manager.instance.lexer(source);
  requireValid(Object.keys(tokens.links).length === 0);
  manager.instance.walkTokens(tokens, (token) => {
    requireValid(token.type !== "html");
    if (token.type === "link" || token.type === "image") requireValid(isSafeWikiHref(token.href));
    if (token.type.startsWith("wikiEntity")) tokenEntity(token as MarkdownToken);
    // The pinned manager applies these marks only to text; keep marked atoms source-only rather than dropping marks.
    if (token.type === "strong" || token.type === "em" || token.type === "del" || token.type === "highlight")
      manager.instance.walkTokens(token.tokens ?? [], (child) => {
        requireValid(child.type !== "wikiEntityInline" && child.type !== "wikiEntityMention");
      });
  });
  return manager;
}
