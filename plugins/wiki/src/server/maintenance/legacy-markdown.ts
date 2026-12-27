/** Decode old experimental documents only during explicit maintenance; the runtime codec stays canonical C. */
import { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Marked } from "marked";
import { joinWikiSource, splitWikiSource } from "../../domain/source-body.js";
import { MAX_CONTENT_LENGTH } from "../../domain/limits.js";
import { createWikiExtensions, isSafeWikiHref } from "../../shared/document/markdown.js";
import { inspectWikiSource, serializeWikiMarkdown } from "../../shared/document/markdown-codec.js";
import { checkWikiDocument, checkWikiShape, requireValid } from "../../shared/document/wiki-directive.js";

export type LegacyConversion =
  | { status: "unchanged" | "converted"; content: string }
  | {
      status: "unsupported";
      content: string;
      code: "ambiguous_source" | "mixed_format" | "invalid_legacy" | "unknown_directive";
    };
const lexer = new Marked({ breaks: true, gfm: true });
let codec: Editor | undefined;

/** Reuse a headless maintenance-only editor; no original-source cache is registered for its old model. */
function editor() {
  codec ??= new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  return codec;
}

/** Preserve every field except the one approved non-user Mention node-type normalization. */
function normalized(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const node = value as Record<string, unknown>;
  const attrs = node.attrs as Record<string, unknown> | undefined;
  return {
    ...node,
    ...(node.type === "wikiEntityMention" && attrs?.kind !== "user" ? { type: "wikiEntityInline" } : {}),
    ...(Array.isArray(node.content) ? { content: node.content.map(normalized) } : {}),
    ...(Array.isArray(node.marks) ? { marks: node.marks.map(normalized) } : {}),
  };
}

/** Validate legacy native destinations before the pinned pre-C handler can discard unsupported input. */
function nativeBlocks(instance: Editor, source: string): Node[] {
  requireValid(instance.markdown);
  const tokens = lexer.lexer(source);
  requireValid(Object.keys(tokens.links).length === 0);
  lexer.walkTokens(tokens, (token) => {
    requireValid(token.type !== "html");
    if (token.type === "link" || token.type === "image") requireValid(isSafeWikiHref(token.href));
  });
  return (instance.markdown.parse(source).content ?? []).map((block) => instance.schema.nodeFromJSON(block));
}

/** Decode standalone old directives while leaving ordinary C-looking text literal under the old grammar. */
function legacyDocument(instance: Editor, body: string) {
  const blocks: Node[] = [];
  let native = "";
  for (const token of lexer.lexer(body)) {
    if (token.type !== "paragraph" || !/^:::wiki(?:\s|$)/.test(token.raw)) {
      native += token.raw;
      continue;
    }
    blocks.push(...nativeBlocks(instance, native.replace(/^\n\n|\n\n$/g, "")));
    native = "";
    const line = token.raw.trimEnd();
    requireValid(!line.includes("\n"));
    if (line === ":::wiki break") continue;
    requireValid(/^:::wiki[ \t]+\{/.test(line));
    const value: unknown = JSON.parse(line.slice(":::wiki".length));
    checkWikiShape(instance.schema, value);
    const node = instance.schema.nodeFromJSON(normalized(value));
    requireValid(node.isBlock && node.type !== instance.schema.topNodeType);
    blocks.push(node);
  }
  blocks.push(...nativeBlocks(instance, native.replace(/^\n\n/, "")));
  if (!blocks.length) blocks.push(instance.schema.node("paragraph"));
  const document = instance.schema.topNodeType.create(null, blocks);
  checkWikiDocument(document);
  return document;
}

/** Reconstruct the verified pre-C coordinate model only for explicit maintenance, never for a runtime request. */
export function legacyReviewDocument(source: string, bodyOnly: boolean) {
  const boundary = splitWikiSource(source);
  requireValid(boundary.kind !== "ambiguous");
  return legacyDocument(editor(), bodyOnly ? boundary.body : source);
}

/** Convert a recognized old document atomically in memory; failures return the exact untouched input and a safe code. */
export function convertLegacyMarkdown(source: string): LegacyConversion {
  // Ordinary Markdown needs no old grammar; avoid its recursive lexer entirely.
  if (!/^(?:\uFEFF)?:::wiki(?:[ \t]|$)/m.test(source)) return { status: "unchanged", content: source };
  try {
    const boundary = splitWikiSource(source);
    if (boundary.kind === "ambiguous") return { status: "unsupported", content: source, code: "ambiguous_source" };
    const directives = lexer
      .lexer(boundary.body)
      .filter((token) => token.type === "paragraph" && /^:::wiki(?:\s|$)/.test(token.raw));
    const legacy = directives.some((token) => /^:::wiki[ \t]+\{/.test(token.raw));
    if (!legacy) {
      const known = directives.every(
        (token) =>
          /^:::wiki (?:syntax 2|break)$/.test(token.raw.trimEnd()) ||
          /^:::wiki rich[ \t]+\{[^\n]*$/.test(token.raw.trimEnd()),
      );
      if (!known) return { status: "unsupported", content: source, code: "unknown_directive" };
      if (directives.length) inspectWikiSource(editor(), boundary.body);
      return { status: "unchanged", content: source };
    }
    if (directives.some((token) => /^:::wiki (?:rich|syntax)(?:\s|$)/.test(token.raw)))
      return { status: "unsupported", content: source, code: "mixed_format" };
    const instance = editor();
    const expected = legacyDocument(instance, boundary.body);
    const content = joinWikiSource(boundary.prefix, serializeWikiMarkdown(instance, expected));
    requireValid(Array.from(content).length <= MAX_CONTENT_LENGTH);
    const converted = splitWikiSource(content);
    requireValid(converted.prefix === boundary.prefix && converted.kind !== "ambiguous");
    requireValid(inspectWikiSource(instance, converted.body).eq(expected));
    return { status: "converted", content };
  } catch {
    return { status: "unsupported", content: source, code: "invalid_legacy" };
  }
}
