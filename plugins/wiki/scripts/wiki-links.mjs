import { fromMarkdown } from "mdast-util-from-markdown";

/** @typedef {{href:string,start:number,end:number,attachment?:{start:number,end:number,filename:string}}} WikiLink */

const allowedAttributes = new Set(["url", "filename", "mime-type", "size"]);
const attribute = /\s+([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
const decodeAttribute = (value) =>
  value.replace(
    /&(amp|quot|apos|lt|gt|#39);/g,
    (entity) =>
      ({
        "&amp;": "&",
        "&quot;": '"',
        "&apos;": "'",
        "&lt;": "<",
        "&gt;": ">",
        "&#39;": "'",
      })[entity],
  );

const openingTag = /<kaneo-attachment(?=\s)/iy;
const closingTag = /\s*\/>/y;
const whitespace = /\s*/y;

function attachmentLink(raw, offset, start) {
  openingTag.lastIndex = start;
  const opening = openingTag.exec(raw);
  if (!opening) return null;
  let index = openingTag.lastIndex;
  const attributes = new Map();
  while (index < raw.length) {
    attribute.lastIndex = index;
    const match = attribute.exec(raw);
    if (!match) break;
    const name = match[1].toLowerCase();
    if (!allowedAttributes.has(name) || attributes.has(name)) return null;
    const value = match[2] ?? match[3];
    const end = offset + attribute.lastIndex - 1;
    attributes.set(name, {
      value: decodeAttribute(value),
      start: end - value.length,
      end,
    });
    index = attribute.lastIndex;
  }
  closingTag.lastIndex = index;
  if (!closingTag.exec(raw)) return null;
  const url = attributes.get("url");
  if (!url?.value) return null;
  return {
    href: url.value,
    start: url.start,
    end: url.end,
    attachment: {
      start: offset + start,
      end: offset + closingTag.lastIndex,
      filename: attributes.get("filename")?.value || "attachment",
    },
  };
}

// Markdown can combine adjacent native attachment tags into one HTML node.
// Preserve the entire node if it contains any other tag or text.
function attachmentGroup(raw, offset) {
  const group = [];
  let cursor = 0;
  while (cursor < raw.length) {
    whitespace.lastIndex = cursor;
    whitespace.exec(raw);
    cursor = whitespace.lastIndex;
    if (cursor === raw.length) break;
    const link = attachmentLink(raw, offset, cursor);
    if (!link) return [];
    group.push(link);
    cursor = link.attachment.end - offset;
  }
  return group;
}

/**
 * Parse CommonMark to get the exact offsets of link destinations.
 * Ignore matching text in labels, titles, code, HTML attributes, and plain text.
 * @param {string} source
 * @returns {WikiLink[]}
 */
export function parseWikiLinks(source) {
  if (!source) return [];
  const destinations = new WeakMap();
  /** @type {import("mdast-util-from-markdown").Handle} */
  function remember(token) {
    const start = token.start.offset,
      end = token.end.offset;
    const angled = source[start] === "<";
    destinations.set(this.stack.at(-1), {
      start: start + Number(angled),
      end: end - Number(angled),
    });
  }
  const ast = fromMarkdown(source, {
    mdastExtensions: [
      {
        enter: {
          resourceDestination: remember,
          definitionDestination: remember,
        },
      },
    ],
  });
  const nodes = [ast];
  const definitions = new Map();
  const referenced = new Set();
  const links = [];
  while (nodes.length) {
    const node = nodes.pop();
    if (node.type === "linkReference" || node.type === "imageReference") referenced.add(node.identifier);
    else if (node.type === "definition") {
      if (!definitions.has(node.identifier)) definitions.set(node.identifier, node);
    } else if (node.type === "link" || node.type === "image") {
      const position = destinations.get(node);
      if (position) links.push({ ...position, href: node.url });
    } else if (node.type === "html") {
      const start = node.position.start.offset,
        end = node.position.end.offset;
      for (const link of attachmentGroup(source.slice(start, end), start)) links.push(link);
    }
    if (node.children) {
      for (let i = node.children.length - 1; i >= 0; i--) nodes.push(node.children[i]);
    }
  }
  for (const id of referenced) {
    const def = definitions.get(id);
    const position = def && destinations.get(def);
    if (position) links.push({ ...position, href: def.url });
  }
  return links.sort((a, b) => a.start - b.start);
}

/**
 * @param {string} source
 * @param {(href:string)=>string|null|undefined} resolve
 * @param {{links?:WikiLink[],attachmentAsMarkdown?:boolean}} options
 */
export function transformWikiLinks(source, resolve, options = {}) {
  const chunks = [];
  let cursor = 0;
  for (const entry of options.links ?? parseWikiLinks(source)) {
    const replacement = resolve(entry.href);
    if (!replacement) continue;
    let { start, end } = entry;
    let target = replacement;
    if (entry.attachment && options.attachmentAsMarkdown) {
      ({ start, end } = entry.attachment);
      const label = entry.attachment.filename.replace(/[\r\n]/g, " ").replace(/[\\[\]]/g, "\\$&");
      target = `[${label}](<${replacement}>)`;
    } else if (entry.attachment) {
      target = replacement.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
    }
    chunks.push(source.slice(cursor, start), target);
    cursor = end;
  }
  if (!chunks.length) return source;
  chunks.push(source.slice(cursor));
  return chunks.join("");
}
