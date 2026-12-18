import { load } from "js-yaml";

export type WikiSourceBoundary = {
  kind: "plain" | "header" | "ambiguous";
  prefix: string;
  body: string;
  bodyStart: number;
};

// Empty and comment-only front matter represents an empty mapping.
export function loadWikiHeader(yaml: string): unknown {
  if (yaml === "" || (yaml.endsWith("\n") && yaml.split("\n").every((line) => /^[ \t]*(?:#|\r?$)/.test(line))))
    return {};
  return load(yaml, { maxDepth: 32, maxAliases: 0 });
}

// An ambiguous prefix stays opaque until the author repairs the full source.
export function splitWikiSource(source: string): WikiSourceBoundary {
  const bom = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const opening = /^---[ \t]*(?:\r?\n|$)/.exec(source.slice(bom));
  if (!opening)
    return {
      kind: "plain",
      prefix: source.slice(0, bom),
      body: source.slice(bom),
      bodyStart: bom,
    };
  const start = bom + opening[0].length;
  const delimiter = /(?:^|\n)---[ \t]*(?:\r?\n|$)/g;
  delimiter.lastIndex = start - 1;
  const close = delimiter.exec(source);
  if (close && close.index >= start - 1 && close.index - start <= 65536) {
    const yaml = source.slice(start, close.index + 1);
    try {
      const mapping = loadWikiHeader(yaml);
      if (mapping && typeof mapping === "object" && !Array.isArray(mapping)) {
        const bodyStart = delimiter.lastIndex;
        return {
          kind: "header",
          prefix: source.slice(0, bodyStart),
          body: source.slice(bodyStart),
          bodyStart,
        };
      }
    } catch {
      // Invalid, duplicate or unsupported YAML must survive source recovery.
    }
  }
  return {
    kind: "ambiguous",
    prefix: source,
    body: "",
    bodyStart: source.length,
  };
}

// A closing delimiter at EOF needs its original line ending when a body is added.
export function wikiPrefixForBody(prefix: string, body: string) {
  if (body && prefix.includes("\n") && !prefix.endsWith("\n"))
    return prefix + (prefix.includes("\r\n") ? "\r\n" : "\n");
  return prefix;
}

export function joinWikiSource(prefix: string, body: string) {
  return wikiPrefixForBody(prefix, body) + body;
}

// A removed header can expose a YAML-looking example at the start of the merged body.
export function joinMergedSource(prefix: string, body: string) {
  const source = joinWikiSource(prefix, body);
  const boundary = splitWikiSource(source);
  return boundary.kind !== "ambiguous" && boundary.body === body ? source : null;
}
