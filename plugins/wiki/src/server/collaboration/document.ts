import { Editor } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";
import { prosemirrorToYDoc, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap";
import { HTTPException } from "hono/http-exception";
import * as Y from "yjs";
import { MAX_CONTENT_LENGTH } from "../../contracts.js";
import { createWikiExtensions, parseWikiMarkdown, serializeWikiMarkdown } from "../../shared/document/markdown.js";
import { requireValid } from "../../shared/document/wiki-directive.js";
import { invalid } from "../store/db.js";

export type StoredDocument = { state: Buffer; vector: Buffer };

function decode(value: string) {
  const data = Buffer.from(value, "base64");
  requireValid(data.toString("base64") === value);
  return data;
}

export function readVector(value: string) {
  try {
    const vector = decode(value);
    const decoded = Y.decodeStateVector(vector);
    requireValid(vector.equals(Y.encodeStateVector(decoded)));
    return vector;
  } catch {
    throw invalid("Invalid Wiki state vector");
  }
}

function withEditor<T>(fn: (editor: Editor) => T) {
  const editor = new Editor({
    element: null,
    extensions: createWikiExtensions(),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });
  try {
    return fn(editor);
  } finally {
    editor.destroy();
  }
}

function encode(doc: Y.Doc): StoredDocument {
  const state = Buffer.from(Y.encodeStateAsUpdate(doc));
  const vector = Buffer.from(Y.encodeStateVector(doc));
  requireValid(state.length <= 4_000_000 && vector.length <= 48_000);
  return { state, vector };
}

export function seedDocument(source: string) {
  return withEditor((editor) => {
    try {
      const original = parseWikiMarkdown(editor, source);
      const doc = prosemirrorToYDoc(original, "default");
      try {
        const roundTrip = yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment("default"), editor.schema);
        requireValid(original.eq(roundTrip));
        return encode(doc);
      } finally {
        doc.destroy();
      }
    } catch {
      // Some legacy Markdown or atom marks cannot be expressed in the shared
      // document. Keep the original editable in source mode, without conversion.
      throw new HTTPException(422, { message: "Wiki source editing required" });
    }
  });
}

// Reject non-editor data before integration, including nested documents and
// formatting keys that would otherwise be discarded by the schema.
function validateUpdate(update: Uint8Array, schema: Schema, stored = false) {
  const { structs } = Y.decodeUpdate(update);
  requireValid(stored || structs.length <= 50_000);
  for (const item of structs) {
    requireValid(item.length > 0 && (stored || item.length <= MAX_CONTENT_LENGTH * 2));
    if (!(item instanceof Y.Item)) continue;
    const { content, parentSub } = item;
    // In the V1 wire format a string parent identifies a top-level
    // shared type. Only the list content of the editor fragment is valid.
    if (typeof item.parent === "string") requireValid(item.parent === "default" && parentSub === null);
    requireValid(!parentSub || !["__proto__", "constructor", "prototype"].includes(parentSub));
    if (content instanceof Y.ContentType) {
      const type = content.type;
      requireValid(
        type instanceof Y.XmlText || (type instanceof Y.XmlElement && Object.hasOwn(schema.nodes, type.nodeName)),
      );
    } else if (content instanceof Y.ContentFormat) {
      const mark = schema.marks[content.key.replace(/--[a-zA-Z0-9+/=]{8}$/, "")];
      requireValid(mark?.spec);
      if (content.value !== null) {
        requireValid(typeof content.value === "object" && !Array.isArray(content.value));
        for (const key of Object.keys(content.value)) requireValid(Object.hasOwn(mark.spec.attrs ?? {}, key));
      }
    } else {
      requireValid(
        content instanceof Y.ContentString || content instanceof Y.ContentDeleted || content instanceof Y.ContentAny,
      );
    }
  }
}

function checkTree(fragment: Y.XmlFragment, schema: Schema, depth = 0) {
  requireValid(depth <= 100);
  for (const node of fragment.toArray()) {
    if (node instanceof Y.XmlText) {
      requireValid(Object.keys(node.getAttributes()).length === 0);
      continue;
    }
    requireValid(node instanceof Y.XmlElement);
    const spec = schema.nodes[node.nodeName]?.spec;
    requireValid(spec);
    for (const key of Object.keys(node.getAttributes())) requireValid(Object.hasOwn(spec.attrs ?? {}, key));
    checkTree(node, schema, depth + 1);
  }
}

/** Inspect a complete saved model without allowing the binding to repair or discard its content. */
function projectDocument(doc: Y.Doc, schema: Schema) {
  const fragment = doc.getXmlFragment("default");
  requireValid(!doc.store.pendingStructs && !doc.store.pendingDs && doc.share.size === 1);
  checkTree(fragment, schema);
  let repaired = false;
  const observe = () => {
    repaired = true;
  };
  doc.on("update", observe);
  try {
    const projected = yXmlFragmentToProseMirrorRootNode(fragment, schema);
    requireValid(!repaired);
    return projected;
  } finally {
    doc.off("update", observe);
  }
}

/** Compare an unverified saved generation with the sole current C model before reuse. */
export function inspectStoredDocument(source: string, state: Buffer): "match" | "mismatch" | "unsupported" {
  return withEditor((editor) => {
    let original;
    try {
      original = parseWikiMarkdown(editor, source);
    } catch {
      return "unsupported";
    }
    const doc = new Y.Doc();
    try {
      // A valid stored snapshot can compact many bounded edits into one large deleted range.
      requireValid(state.length <= 4_000_000);
      validateUpdate(state, editor.schema, true);
      Y.applyUpdate(doc, state);
      return original.eq(projectDocument(doc, editor.schema)) ? "match" : "mismatch";
    } catch {
      return "mismatch";
    } finally {
      doc.destroy();
    }
  });
}

// Always merge into an isolated copy. No failed update can leak into the next
// request, even if the SQL transaction later rolls back.
export function mergeDocument(source: string, state: Buffer, update: string) {
  return withEditor((editor) => {
    const doc = new Y.Doc();
    try {
      const original = parseWikiMarkdown(editor, source);
      Y.applyUpdate(doc, state);
      requireValid(original.eq(projectDocument(doc, editor.schema)));
      const message = decode(update);
      validateUpdate(message, editor.schema);
      Y.applyUpdate(doc, message);
      const projected = projectDocument(doc, editor.schema);
      const content = original.eq(projected) ? source : serializeWikiMarkdown(editor, projected);
      requireValid(!content.includes("\0"));
      return { ...encode(doc), content };
    } catch {
      throw invalid("Invalid Wiki collaboration update");
    } finally {
      doc.destroy();
    }
  });
}

export function diff(state: Buffer, vector: Buffer) {
  return Buffer.from(Y.diffUpdate(state, vector)).toString("base64");
}
