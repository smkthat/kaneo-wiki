import { expect, it } from "vitest";
import { reviewCodec } from "../../web/components/review/codec.js";
import { inspectWikiSource } from "../../shared/document/markdown-codec.js";
import { resolveAnchors } from "./anchors.js";

it("keeps overlapping threads attached across unrelated edits, orphans deleted or ambiguous targets and handles empty node quotes", () => {
  const anchor = { revision: 1, from: 1, to: 6, quote: "Hello" };
  const resolve = resolveAnchors({
    content: "Start\n\nHello there",
    revision: 2,
  });
  expect(resolve(anchor, "Hello there")).toMatchObject({
    from: 8,
    to: 13,
    revision: 2,
    quote: "Hello",
  });
  expect(resolve({ ...anchor, from: 2, quote: "ello" }, "Hello there")).toMatchObject({ from: 9, to: 13 });
  expect(resolveAnchors({ content: "Bye", revision: 3 })(anchor, "Hello there")).toBeNull();
  expect(resolveAnchors({ content: "Hello\n\nHello", revision: 3 })(anchor, "Hello")).toBeNull();
  expect(
    resolveAnchors({ content: "Line\n\n---", revision: 3 })({ revision: 1, from: 0, to: 1, quote: "" }, "---"),
  ).toMatchObject({ from: 6, to: 7 });
});

it("uses paragraph context for repeated quotes without reattaching a removed target to another occurrence", () => {
  const base = "First book\n\nLast book";
  const anchor = { revision: 1, from: 7, to: 11, quote: "book" };
  expect(
    resolveAnchors({
      content: "Start\n\nFirst book\n\nLast book",
      revision: 2,
    })(anchor, base),
  ).toMatchObject({ from: 14, to: 18 });
  expect(resolveAnchors({ content: "Last book", revision: 2 })(anchor, base)).toBeNull();
});

it("validates legacy and body anchor ranges against the original ProseMirror tree", () => {
  const header = "---\ntags: [Ops]\n---\n\n";
  const body = "A 🧭 unique paragraph";
  const base = header + body;
  const codec = reviewCodec();
  try {
    const full = inspectWikiSource(codec, base),
      typed = inspectWikiSource(codec, body);
    let legacyFrom = 0,
      bodyFrom = 0;
    full.descendants((node, pos) => {
      if (node.text?.includes("unique")) legacyFrom = pos + node.text.indexOf("unique");
    });
    typed.descendants((node, pos) => {
      if (node.text?.includes("unique")) bodyFrom = pos + node.text.indexOf("unique");
    });
    expect(legacyFrom).toBeGreaterThan(bodyFrom);
    const legacy = {
      revision: 1,
      from: legacyFrom,
      to: legacyFrom + 6,
      quote: "unique",
    };
    const next = resolveAnchors({
      revision: 2,
      content: base.replace("Ops", "Long name"),
    });
    expect(next(legacy, base)).toMatchObject({
      from: bodyFrom,
      to: bodyFrom + 6,
    });
    expect(next({ ...legacy, format: "body-v1", from: bodyFrom, to: bodyFrom + 6 }, base)).toMatchObject({
      from: bodyFrom,
    });
    expect(next({ ...legacy, from: 1, to: 2, quote: "t" }, base)).toBeNull();
    expect(resolveAnchors({ revision: 1, content: base })({ ...legacy, quote: "wrong" }, base)).toBeNull();
  } finally {
    codec.destroy();
  }
});

it("keeps ambiguous legacy quotes on their thread and preserves known body coordinates", () => {
  const content = "---\ntags: []\n---\n\nSame\n\nSame";
  const codec = reviewCodec();
  try {
    const tree = inspectWikiSource(codec, content);
    let from = -1;
    tree.descendants((node, pos) => {
      if (node.text === "Same" && from < 0) from = pos;
    });
    const resolve = resolveAnchors({ revision: 2, content });
    expect(resolve({ revision: 1, from, to: from + 4, quote: "Same" }, content)).toBeNull();
    const next = resolveAnchors({
      revision: 2,
      content: content.replace("[]", "[QA]"),
    });
    expect(next({ revision: 1, from: 1, to: 5, quote: "Same", format: "body-v1" }, content)).toMatchObject({
      from: 1,
      to: 5,
      format: "body-v1",
    });
  } finally {
    codec.destroy();
  }
});

it.each([
  ["Alpha beta", "eta", 9],
  ["aaaa", "a", 2],
] as const)("maps legacy BOM coordinates in %s without guessing between repeated quotes", (body, quote, from) => {
  const source = "\ufeff" + body;
  const anchor = { revision: 1, from, to: from + quote.length, quote };
  const resolve = resolveAnchors({ content: source, revision: 1 });
  expect(resolve(anchor, source)).toMatchObject({
    from: from - 1,
    to: anchor.to - 1,
    format: "body-v1",
  });
  expect(resolve({ ...anchor, quote: "x" }, source)).toBeNull();
});

it("maps a verified legacy quote past a BOM that changed heading syntax", () => {
  const source = "\ufeff# Title\n\nA lasting example";
  const codec = reviewCodec();
  try {
    const verified = expect.objectContaining({ from: 10, to: 17, format: "body-v1" });
    for (const [original, expected] of [
      [source, verified],
      [source + "\n\nAnother lasting example", null],
    ] as const) {
      const doc = inspectWikiSource(codec, original);
      let from = 0;
      doc.descendants((node, at) => {
        if (!from && node.text?.includes("lasting")) from = at + node.text.indexOf("lasting");
      });
      const anchor = { revision: 1, from, to: from + 7, quote: "lasting" };
      for (const content of [original, original.replace("\ufeff", "\ufeff---\ntags: [A]\n---\n")]) {
        const result = resolveAnchors({ content, revision: 2 })(anchor, original);
        expect(result).toEqual(expected);
      }
    }
  } finally {
    codec.destroy();
  }
});
