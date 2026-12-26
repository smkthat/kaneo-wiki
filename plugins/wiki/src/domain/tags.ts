/** Read and merge ordered label assignments without rewriting unrelated source bytes. */
import { EVENT_ID, parseEvents } from "js-yaml";
import { loadWikiHeader, splitWikiSource } from "./source-body.js";

const unsupported = () => new Error("wiki_tags_source_required");
export const tagKey = (name: string) => name.trim().toLowerCase();

export const validTagName = (name: string) =>
  name.trim().length > 0 && name.trim().length <= 512 && !/\p{Cc}/u.test(name);

export function uniqueTagNames(input: unknown): string[] {
  if (!Array.isArray(input)) throw unsupported();
  const names = new Map<string, string>();
  for (const item of input) {
    if (typeof item !== "string" || !validTagName(item)) throw unsupported();
    const name = item.trim();
    if (!names.has(tagKey(name))) names.set(tagKey(name), name);
  }
  return [...names.values()];
}

function metadata(source: string) {
  const split = splitWikiSource(source);
  if (split.kind === "ambiguous") throw unsupported();
  const end = split.kind === "header" ? split.prefix.lastIndexOf("---") : split.prefix.length;
  const start = split.kind === "header" ? split.prefix.indexOf("\n") + 1 : end;
  const yaml = source.slice(start, end);
  const fields = loadWikiHeader(yaml) as Record<string, unknown>;
  const names = uniqueTagNames(Object.hasOwn(fields, "tags") ? (fields.tags ?? []) : []);
  return { split, start, end, yaml, fields, names };
}

export function taggedSourceBoundary(source: string) {
  return metadata(source).split;
}

export function readTags(source: string) {
  return metadata(source).names;
}

export function hasCanonicalNames(source: string, names: readonly string[]) {
  const { fields } = metadata(source);
  return JSON.stringify(fields.tags ?? []) === JSON.stringify(names);
}

function tagRange(start: number, end: number, yaml: string, fields: Record<string, unknown>) {
  let from = end;
  let to = end;
  if (Object.hasOwn(fields, "tags")) {
    // Accept a single top-level pair with an inline value or a simple block list.
    // Never guess ownership of comments, blank lines or flow-map punctuation.
    const match = /^(?:tags|'tags'|"tags")[ \t]*:[^\r\n]*(?:\r?\n[ \t]*-[ \t]+[^\r\n]*)*\r?\n/m.exec(yaml);
    if (!match) throw unsupported();
    // Parser offsets distinguish a literal hash in a name from a YAML comment.
    if (match[0].includes("#")) {
      let cursor = 0;
      for (const event of parseEvents(match[0], { maxDepth: 32 })) {
        if (event.type !== EVENT_ID.SCALAR) continue;
        if (match[0].slice(cursor, event.valueStart).includes("#")) throw unsupported();
        cursor = event.valueEnd;
      }
      if (match[0].slice(cursor).includes("#")) throw unsupported();
    }
    from = start + match.index;
    to = from + match[0].length;
  }
  return { from, to };
}

function describePrefix(source: string) {
  const meta = metadata(source);
  if (meta.split.body) throw unsupported();
  const { from, to } = tagRange(meta.start, meta.end, meta.yaml, meta.fields);
  return {
    ...meta,
    source,
    from,
    to,
    pair: source.slice(from, to),
    other: patchTags(source, []),
  };
}

type LabelPrefix = ReturnType<typeof describePrefix>;

// Either unchanged side of a moved pair can locate its insertion point in a newer header.
function pairPosition(layout: LabelPrefix, other: string) {
  const before = layout.source.slice(0, layout.from),
    after = layout.source.slice(layout.to);
  const left = other.startsWith(before) ? before.length : -1;
  const right = other.endsWith(after) ? other.length - after.length : -1;
  if ((left < 0 && right < 0) || (left >= 0 && right >= 0 && left !== right)) throw unsupported();
  return left >= 0 ? left : right;
}

function applyLabelPair(target: LabelPrefix, labels: LabelPrefix, at: number) {
  if (at === target.from && target.pair === labels.pair) return target.source;
  const merged = target.other.slice(0, at) + labels.pair + target.other.slice(at);
  if (patchTags(merged, []) !== target.other || JSON.stringify(readTags(merged)) !== JSON.stringify(labels.names))
    throw unsupported();
  return merged;
}

function matchingFirstEnvelope(base: string, labels: LabelPrefix, rest: LabelPrefix) {
  if ((base !== "" && base !== "\ufeff") || !labels.pair || !labels.other.startsWith(base)) return false;
  const lines = rest.yaml.split(/(?<=\n)/);
  const trivia = (line: string) => /^[ \t]*(?:#[^\n]*)?\r?\n$/.test(line);
  const opening = rest.source.slice(0, rest.start),
    closing = rest.source.slice(rest.end);
  if (opening + closing === labels.other) return true;
  if (opening + lines.filter(trivia).join("") + closing !== labels.other) return false;
  // A comment-looking line inside a scalar belongs to its value.
  const withoutTrivia = opening + lines.filter((line) => !trivia(line)).join("") + closing;
  return JSON.stringify(metadata(withoutTrivia).fields) === JSON.stringify(rest.fields);
}

/** Keep the exact bytes around one disputed top-level scalar. */
function scalarFrame(line: string | undefined) {
  if (line === undefined) throw unsupported();
  const [, map, key, value, end] = parseEvents(line, { maxDepth: 32 });
  if (
    map?.type !== EVENT_ID.MAPPING ||
    key?.type !== EVENT_ID.SCALAR ||
    key.valueStart !== 0 ||
    value?.type !== EVENT_ID.SCALAR ||
    end?.type !== EVENT_ID.POP
  )
    throw unsupported();
  return [line.slice(0, value.valueStart), line.slice(value.valueEnd)] as const;
}

/** After review the author can choose a disputed scalar if every surrounding byte agrees. */
function sameScalarEdit(base: string, head: string, next: string) {
  const original = base.split("\n");
  const sides = [head.split("\n"), next.split("\n")];
  if (sides.some((part) => part.length !== original.length)) return false;
  const changed = original.findIndex((line, i) => sides.some((part) => part[i] !== line));
  if (changed < 0 || sides.some((part) => part.some((line, i) => i !== changed && line !== original[i]))) return false;
  const [prefix, suffix] = scalarFrame(original[changed]);
  return sides.every((part) => {
    const [before, after] = scalarFrame(part[changed]);
    return before === prefix && after === suffix;
  });
}

/** Compare ordered assignments using canonical label keys. */
export function sameAssignments(left: string[], right: string[]) {
  return (
    left.length === right.length &&
    left.every((name, i) => {
      const other = right[i];
      return other !== undefined && tagKey(name) === tagKey(other);
    })
  );
}

/** Choose the raw tags pair and the remaining header separately, without serializing either. */
export function mergeLabelPrefixes(base: string, head: string, next: string, reviewed = false) {
  const original = describePrefix(base),
    current = describePrefix(head),
    proposed = describePrefix(next);
  let labels = proposed.pair === original.pair ? current : proposed;
  if (current.pair !== original.pair && proposed.pair !== original.pair && current.pair !== proposed.pair) {
    // Saving resolves directory spelling and removes an explicitly cleared last label.
    if (sameAssignments(current.names, proposed.names)) labels = current;
    else if (!reviewed) throw unsupported();
  }

  let target: LabelPrefix;
  if (current.other === proposed.other) target = labels;
  else if (proposed.other === original.other || matchingFirstEnvelope(base, proposed, current)) target = current;
  else if (
    current.other === original.other ||
    matchingFirstEnvelope(base, current, proposed) ||
    (reviewed && sameScalarEdit(original.other, current.other, proposed.other))
  )
    target = proposed;
  else throw unsupported();

  let at = target.from;
  if (original.pair && labels.pair) {
    const moves = [current, proposed].filter(
      (side) => side.pair && side.other === original.other && side.from !== original.from,
    );
    const [first, second] = moves;
    if (!reviewed && first && second && first.from !== second.from) throw unsupported();
    const moved = moves.at(-1);
    if (moved && moved !== target) {
      at = pairPosition(moved, target.other);
      if (target.pair && target.from !== at && target.from !== pairPosition(original, target.other))
        throw unsupported();
    }
  }
  return applyLabelPair(target, labels, at);
}

export function patchTags(source: string, values: readonly string[]) {
  const names = uniqueTagNames(values);
  const { split, start, end, yaml, fields } = metadata(source);
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const pair = names.length ? "tags: " + JSON.stringify(names) + eol : "";
  if (split.kind === "plain") {
    if (!pair) return source;
    const next = split.prefix + "---" + eol + pair + "---" + eol + split.body;
    if (metadata(next).split.body !== split.body) throw unsupported();
    return next;
  }

  const { from, to } = tagRange(start, end, yaml, fields);
  const next = source.slice(0, from) + pair + source.slice(to);
  const checked = metadata(next);
  const { tags: _old, ...before } = fields;
  const { tags: _new, ...after } = checked.fields;
  if (
    checked.split.body !== split.body ||
    JSON.stringify(before) !== JSON.stringify(after) ||
    JSON.stringify(checked.names) !== JSON.stringify(names) ||
    (!names.length && Object.hasOwn(checked.fields, "tags"))
  )
    throw unsupported();
  return next;
}
