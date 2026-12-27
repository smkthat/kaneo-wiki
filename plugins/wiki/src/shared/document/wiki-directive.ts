/** Validate and encode structured Wiki blocks outside native Markdown. */
import type { Attrs, Mark, Node, Schema } from "@tiptap/pm/model";
import { TableMap } from "@tiptap/pm/tables";
import { isSafeWikiHref } from "./wiki-href.js";

export function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new RangeError("Invalid or unsupported Wiki Markdown");
}

const urlKey = /(?:href|url|src|poster)$/i;
const assetRoute = /\/api\/(?:plugins\/wiki\/projects\/|wiki\/assets\/)/;
const asset = /^\[asset\]\(<([^<>]+)>\)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Reject unknown fields and excessive nesting before ProseMirror can discard extra properties. */
export function checkWikiShape(schema: Schema, value: unknown, depth = 0, mark = false, assetWrappers = true) {
  requireValid(depth <= 100 && isRecord(value) && typeof value.type === "string");
  const types = mark ? schema.marks : schema.nodes;
  const type = types[value.type];
  requireValid(Object.hasOwn(types, value.type) && type);
  const allowed = mark
    ? ["type", "attrs"]
    : value.type === "text"
      ? ["type", "marks", "text"]
      : ["type", "attrs", "content", "marks"];
  requireValid(Object.keys(value).every((key) => allowed.includes(key)));
  if (value.type === "text") requireValid(typeof value.text === "string");
  if ("attrs" in value) {
    requireValid(isRecord(value.attrs));
    for (const [key, attr] of Object.entries(value.attrs)) {
      requireValid(Object.hasOwn(type.spec.attrs ?? {}, key));
      if (assetWrappers && urlKey.test(key) && typeof attr === "string") {
        const destination = asset.exec(attr);
        // ZIP import/export only recognizes CommonMark destinations.
        requireValid(destination || !assetRoute.test(attr));
        if (destination) {
          requireValid(destination[1]);
          value.attrs[key] = destination[1];
        }
      }
    }
  }
  if ("marks" in value) {
    requireValid(Array.isArray(value.marks));
    for (const item of value.marks) checkWikiShape(schema, item, depth + 1, true, assetWrappers);
  }
  if ("content" in value) {
    requireValid(Array.isArray(value.content));
    for (const child of value.content) checkWikiShape(schema, child, depth + 1, false, assetWrappers);
  }
}

function validAttribute(key: string, value: unknown, attrs: Attrs, defaultValue: unknown) {
  if (/^(on|style$|srcdoc$|srcset$|formaction$|action$|__proto__$|constructor$|prototype$)/i.test(key)) return false;
  if (urlKey.test(key))
    return isSafeWikiHref(value) && !asset.test(value) && (key === "href" || !/^mailto:/i.test(value.trim()));
  if (value === null) return defaultValue === null;
  switch (key) {
    case "alt":
    case "blockId":
    case "captions":
    case "title":
    case "latex":
    case "rt":
    case "name":
    case "language":
      return typeof value === "string";
    case "fontFamily":
      return typeof value === "string" && /^[a-z][a-z -]{0,60}$/i.test(value);
    case "fontSize":
      return typeof value === "string" && /^(?:[89]|[1-8]\d|9[0-6])px$/.test(value);
    case "lineHeight":
      return typeof value === "string" && /^(?:[12](?:\.\d{1,2})?|3)$/.test(value);
    case "target":
      return value === "_blank" || value === "_self";
    case "rel":
    case "class":
      return value === defaultValue;
    case "level":
      return Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 6;
    case "width":
    case "height":
    case "colspan":
    case "rowspan":
      return Number.isInteger(value) && Number(value) > 0 && Number(value) <= (key.endsWith("span") ? 1000 : 100000);
    case "colwidth":
      return (
        Array.isArray(value) &&
        value.length === attrs.colspan &&
        value.every((n) => Number.isInteger(n) && n >= 0 && n <= 100000)
      );
    case "start":
    case "size":
      return Number.isSafeInteger(value) && Number(value) >= 0;
    case "align":
      return value === "left" || value === "center" || value === "right";
    case "textAlign":
      return value === "left" || value === "center" || value === "right" || value === "justify";
    case "color":
    case "backgroundColor":
      return typeof value === "string" && /^(#[\da-f]{3,8}|[a-z]+)$/i.test(value);
  }
  // New extension attributes may carry plain data, never arbitrary DOM specs.
  if (defaultValue != null && typeof value !== typeof defaultValue) return false;
  return typeof value === "string" || typeof value === "boolean" || Number.isFinite(value);
}

/** Validate every supplied attribute against the owning schema and node constraints. */
function checkAttrs(item: Node | Mark) {
  const { attrs, type } = item;
  const specs = type.spec.attrs ?? {};
  for (const [key, value] of Object.entries(attrs)) {
    const spec = specs[key];
    requireValid(Object.hasOwn(specs, key) && spec && validAttribute(key, value, attrs, spec.default));
  }
  if (type.name === "embedBlock") requireValid(attrs.mode === "embed" || attrs.mode === "link");
  if (type.name === "orderedList") requireValid(attrs.type === null || ["1", "i", "I", "a", "A"].includes(attrs.type));
  if (type.name.startsWith("wikiEntity")) {
    requireValid(
      ["page", "task", "project", "user"].includes(attrs.kind) &&
        typeof attrs.id === "string" &&
        /^[A-Za-z0-9_-]{1,256}$/.test(attrs.id),
    );
    if (type.name === "wikiEntityMention") requireValid(attrs.kind === "user");
  }
}

/** Bound the expanded grid, including carried spans, before TableMap allocates it. */
function checkTable(table: Node) {
  const height = table.childCount;
  requireValid(height <= 1000);
  const widths = Array.from({ length: height }, () => 0);
  table.forEach((row, _, index) => {
    row.forEach((cell) => {
      const { colspan, rowspan } = cell.attrs;
      requireValid(index + rowspan <= height);
      for (let y = index; y < index + rowspan; y++) {
        const previous = widths[y];
        requireValid(previous !== undefined);
        const width = previous + colspan;
        requireValid(width <= 1000 && width * height <= 20_000);
        widths[y] = width;
      }
    });
  });
  requireValid(!TableMap.get(table).problems);
}

export function checkWikiDocument(doc: Node) {
  doc.check();
  checkAttrs(doc);
  const tables: Node[] = [];
  doc.descendants((node) => {
    checkAttrs(node);
    if (node.type.spec.tableRole === "table") tables.push(node);
    for (const mark of node.marks) checkAttrs(mark);
  });
  for (const table of tables) checkTable(table);
}

export function readDirective(schema: Schema, source: string) {
  const value: unknown = JSON.parse(source);
  checkWikiShape(schema, value);
  const node = schema.nodeFromJSON(value);
  requireValid(node.isBlock && node.type !== schema.topNodeType);
  return node;
}

export function writeDirective(node: Node) {
  // Keep local destinations visible to the existing CommonMark import/export
  // pipeline. Escape literal link syntax, HTML and code spans in ordinary text.
  const content = JSON.stringify(node.toJSON()).replace(
    /(?:"(\w+)":)?"((?:\\.|[^"\\])*)"/g,
    (token: string, key: string | undefined, value: string) => {
      if (key && urlKey.test(key) && assetRoute.test(value) && !/[<>"\\\s]/.test(value)) {
        return `"${key}":"[asset](<${value}>)"`;
      }
      return token.replaceAll("<", "\\u003c").replaceAll("\x60", "\\u0060").replaceAll("](", "\\u005d(");
    },
  );
  return `:::wiki rich ${content}`;
}
