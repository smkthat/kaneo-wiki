/** Parse and serialize Markdown while preserving reversible document content. */
import type { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Marked } from "marked";
import { checkWikiDocument, readDirective, requireValid, writeDirective } from "./wiki-directive.js";
import { compactManager, inspectCompactTokens } from "./compact-codec.js";

const lexer = new Marked({ breaks: true, gfm: true });
const originals = new WeakMap<Editor, { source: string; doc: Node }>();

function nativeBlocks(editor: Editor, source: string) {
  requireValid(editor.markdown);
  if (!source) return [];
  const manager = inspectCompactTokens(editor, source);
  return (manager.parse(source).content ?? []).map((block) => editor.schema.nodeFromJSON(block));
}

/** Treat the current optional declaration as metadata, never as a parser/writer selector. */
function sourceBody(source: string) {
  if (!/^:::wiki syntax(?:\s|$)/.test(source)) return { prefix: "", body: source };
  const marker = /^:::wiki syntax 2(?:(\r?\n)(?:\r?\n|$)|$)/.exec(source);
  requireValid(marker);
  return { prefix: marker[0], body: source.slice(marker[0].length) };
}

export function inspectWikiSource(editor: Editor, source: string) {
  const { schema } = editor;
  source = sourceBody(source).body;
  const blocks: Node[] = [];
  if (!/^:::wiki(?:\s|$)/m.test(source)) {
    blocks.push(...nativeBlocks(editor, source));
  } else {
    // Only standalone top-level paragraphs are directives. Fenced examples,
    // quoted text and literal inline syntax must stay in the Markdown parser.
    let native = "";
    const tokens = lexer.lexer(source);
    requireValid(Object.keys(tokens.links).length === 0);
    for (const token of tokens) {
      if (token.type === "paragraph" && /^:::wiki(?:\s|$)/.test(token.raw)) {
        blocks.push(...nativeBlocks(editor, native.replace(/^\n\n|\n\n$/g, "")));
        native = "";
        const line = token.raw.trimEnd();
        requireValid(!line.includes("\n"));
        if (line !== ":::wiki break") {
          requireValid(line.startsWith(":::wiki rich "));
          blocks.push(readDirective(schema, line.slice(":::wiki rich".length)));
        }
      } else {
        native += token.raw;
      }
    }
    blocks.push(...nativeBlocks(editor, native.replace(/^\n\n/, "")));
  }
  if (!blocks.length) blocks.push(schema.node("paragraph"));
  const doc = schema.topNodeType.create(null, blocks);
  checkWikiDocument(doc);
  return doc;
}

/** Track the unedited source for this page's editor, including undo back to the original document. */
export function parseWikiMarkdown(editor: Editor, source: string) {
  const doc = inspectWikiSource(editor, source);
  originals.set(editor, { source, doc });
  return doc;
}

function reversible(editor: Editor, doc: Node, source: string) {
  try {
    return doc.eq(inspectWikiSource(editor, source));
  } catch {
    return false;
  }
}

// Extension renderers may support only a subset of otherwise valid nodes.
function tryNative(editor: Editor, doc: Node) {
  requireValid(editor.markdown);
  try {
    let source = compactManager(editor).serialize(doc.toJSON());
    // A leading "---" would be read as a YAML delimiter when the page reopens.
    if (doc.firstChild?.type.name === "horizontalRule") source = source.replace(/^---(?=\n|$)/, "***");
    return reversible(editor, doc, source) ? source : null;
  } catch {
    return null;
  }
}

const blockSources = new WeakMap<Node, string>();

function writeBlock(editor: Editor, node: Node) {
  const cached = blockSources.get(node);
  if (cached !== undefined) return cached;
  const doc = editor.schema.topNodeType.create(null, node);
  const source = tryNative(editor, doc) ?? writeDirective(node);
  blockSources.set(node, source);
  return source;
}

/** An edited nonempty body needs a complete declaration separator, including EOF-only originals. */
function joinDeclaration(prefix: string, body: string) {
  if (!prefix || !body) return prefix + body;
  const newline = prefix.includes("\r\n") ? "\r\n" : "\n";
  return prefix.replace(/(?:\r?\n)*$/, "") + newline + newline + body;
}

export function serializeWikiMarkdown(editor: Editor, doc: Node = editor.state.doc) {
  const original = originals.get(editor);
  if (original?.doc.eq(doc)) return original.source;
  const prefix = sourceBody(original?.source ?? "").prefix;
  requireValid(editor.markdown && doc.type === editor.schema.topNodeType);
  checkWikiDocument(doc);
  const source = tryNative(editor, doc);
  if (source !== null) return joinDeclaration(prefix, source);
  const blocks = doc.content.content.map((block) => writeBlock(editor, block));
  const mixed = joinDeclaration(prefix, blocks.join("\n\n"));
  if (reversible(editor, doc, mixed)) return mixed;
  // Markdown can merge adjacent blocks, e.g. two independent bullet lists.
  const separated = joinDeclaration(prefix, blocks.join("\n\n:::wiki break\n\n"));
  if (reversible(editor, doc, separated)) return separated;
  // A literal, unterminated code fence can also consume a following separator.
  return serializeWikiDirectives(editor, doc);
}

export function serializeWikiDirectives(editor: Editor, doc: Node) {
  const directives = joinDeclaration(
    sourceBody(originals.get(editor)?.source ?? "").prefix,
    doc.content.content.map(writeDirective).join("\n\n"),
  );
  requireValid(reversible(editor, doc, directives));
  return directives;
}
