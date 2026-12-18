import { reviewCodec } from "../src/web/review/model.js";
import { inspectWikiSource } from "../src/web/editor/markdown-codec.js";
import { expect, it } from "vitest";
import { mergeSuggestions, resolveAnchors, validateProposals } from "../src/server/store/review-content.js";

it("merges independent text, mark and structural proposals even when other authors edited the title or body", () => {
  const baseContent = "Intro\n\nShop apples\n\nClosing";
  expect(
    mergeSuggestions("New intro\n\nShop apples\n\nClosing", [
      { baseContent, content: "Intro\n\n**Shop** apples\n\nClosing" },
      { baseContent, content: "Intro\n\nShop grapes\n\nClosing" },
      { baseContent, content: "Intro\n\nShop apples\n\n## Closing" },
    ]),
  ).toBe("New intro\n\n**Shop** grapes\n\n## Closing");
  expect(
    mergeSuggestions("New headline\n\nIntro unchanged", [
      {
        baseContent: "Headline\n\nIntro unchanged",
        content: "Headline\n\nIntro split\n\nSecond block",
      },
    ]),
  ).toBe("New headline\n\nIntro split\n\nSecond block");
});
it("fails closed on overlapping edits, duplicate insertion points and unsafe URLs", () => {
  expect(() =>
    mergeSuggestions("A final draft", [{ baseContent: "A first draft", content: "A third draft" }]),
  ).toThrow();
  expect(() => mergeSuggestions("ABC", [{ baseContent: "AC", content: "AXC" }])).toThrow();
  expect(() => validateProposals("old", ["[bad](javascript:alert(1))"])).toThrow();
});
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

it.each([
  ["A\n\nB", "B\n\nA", "A\n\nBx"],
  ["The dog", "The cat", "The dog barks"],
  ["Red river\n\nOther", "Edited\n\nBlue river", "Blue river\n\nOther"],
  ["Red\n\nOther", "Green\n\nOther\n\nFooter", "Blue\n\nOther"],
  ["Red\n\nOther", "Blue\n\nGreen\n\nOther", "Blue\n\nOther"],
  ["Red\n\nOther", "Blue\n\nOther\n\nBlue", "Blue\n\nOther"],
  ["Red\n\nOther", "Other\n\nBlue\n\nFooter", "Blue\n\nOther"],
  ["The dog", "The hotdog", "The dog barks"],
  ["Shop apples", "Shop pineapples", "Shop grapes"],
  ["A\n\nA", "A", "X\n\nA"],
  ["A\n\nA", "A", "Ax\n\nA"],
  ["A A", "A", "X A"],
  ["Cats eat\n\nDogs eat", "Dogs eat\n\nCats eat", "Cats sleep\n\nDogs eat"],
  ["A\n\nB", "B\n\nA", "A\n\nB\n\nC"],
  ["A\n\nA", "A", "## A\n\nA"],
])("conflicts when a stale target changed, moved or became ambiguous (%s, %s, %s)", (baseContent, head, content) => {
  expect(() => mergeSuggestions(head, [{ baseContent, content }])).toThrow(expect.objectContaining({ status: 409 }));
});

it.each([false, true])("keeps an applied edit and appended blocks (labels already saved: %s)", (saved) => {
  const baseContent = "Red river\r\n\r\n**Other**\r\n";
  const labels = "---\r\ntags: [QA]\r\n---\r\n";
  const content = `${labels}Blue river\r\n\r\n**Other**\r\n`;
  const body = "Blue river\r\n\r\n__Other__\r\n\r\nFooter\r\n";
  const head = saved ? labels + body : body;
  expect(mergeSuggestions(head, [{ baseContent, content }])).toBe(labels + body);
});

it("preserves independent edits to the same paragraph or earlier blocks", () => {
  expect(
    mergeSuggestions("Blue river\n\nRed river\n\nB", [{ baseContent: "Red river\n\nB", content: "Blue river\n\nB" }]),
  ).toBe("Blue river\n\nBlue river\n\nB");
  expect(mergeSuggestions("A dog", [{ baseContent: "The dog", content: "The dog barks" }])).toBe("A dog barks");
  expect(mergeSuggestions("New\n\nA\n\nB", [{ baseContent: "A\n\nB", content: "A\n\nBx" }])).toBe("New\n\nA\n\nBx");
});

it("preserves surrounding Markdown bytes when both neighboring paragraphs changed", () => {
  const baseContent = "First\r\n\r\nMiddle pomegranate\r\n\r\nLast\r\n";
  const head = baseContent.replace("First", "New first").replace("Last", "New last");
  const content = baseContent.replace("pomegranate", "orange");
  expect(mergeSuggestions(head, [{ baseContent, content }])).toBe(head.replace("pomegranate", "orange"));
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

it("rebases independent YAML and body proposals in either order without rewriting the other part", () => {
  const prefix = "\uFEFF---\r\ntags: [Ops]\r\nnested: {a: 1}\r\n---\r\n";
  const baseContent = prefix + "Old  🧭";
  const label = {
    baseContent,
    content: baseContent.replace("[Ops]", "[Docs]"),
  };
  const body = { baseContent, content: prefix + "new  🧭" };
  expect(mergeSuggestions(body.content, [label])).toBe(label.content.replace("Old", "new"));
  expect(mergeSuggestions(label.content, [body])).toBe(label.content.replace("Old", "new"));
  expect(() => mergeSuggestions(label.content.replace("Docs", "QA"), [label])).toThrow();
});

it.each(["\n", "\r\n"])("merges the first paragraph with a concurrent label edit at EOF (%j)", (eol) => {
  const baseContent = ["\uFEFF---", "tags: [QA]", "---"].join(eol);
  const label = {
    baseContent,
    content: baseContent.replace("[QA]", "[Ops]"),
  };
  const body = { baseContent, content: baseContent + eol + "First" };
  const expected = label.content + eol + "First";
  expect(mergeSuggestions(label.content, [body])).toBe(expected);
  expect(mergeSuggestions(body.content, [label])).toBe(expected);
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

it("merges independent label and version proposals in either order", () => {
  const baseContent = "\ufeff---\r\nversion: '1' # retained\r\ntags: [A]\r\n---\r\nBody";
  const version = { baseContent, content: baseContent.replace("'1'", "'2'") };
  const label = { baseContent, content: baseContent.replace("[A]", "[B]") };
  for (const order of [
    [label, version],
    [version, label],
  ]) {
    const merged = mergeSuggestions(baseContent, order);
    expect(merged).toBe(version.content.replace("[A]", "[B]"));
  }
  expect(() =>
    mergeSuggestions(label.content, [{ baseContent, content: baseContent.replace("[A]", "[C]") }]),
  ).toThrow();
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

it.each(["", "---\r\n---\r\n", "---\r\n# Keep\r\n---\r\n"])(
  "merges first labels and the first version without replacing the original envelope (%j)",
  (envelope) => {
    const body = "Body\r\n",
      bom = "\ufeff";
    const baseContent = bom + envelope + body;
    const start = bom + (envelope ? envelope.slice(0, -5) : "---\r\n");
    const end = "---\r\n" + body;
    const tags = { baseContent, content: start + 'tags: ["A"]\r\n' + end };
    const version = {
      baseContent,
      content: start + "version: '1' # Keep quoting\r\n" + end,
    };
    const want = version.content.replace(end, 'tags: ["A"]\r\n' + end);
    for (const order of [
      [tags, version],
      [version, tags],
    ])
      expect(mergeSuggestions(baseContent, order)).toBe(want);
    expect(() =>
      mergeSuggestions(tags.content, [{ baseContent, content: tags.content.replace('"A"', '"B"') }]),
    ).toThrow();
  },
);

it("locates a repeated word between two independent edits", () => {
  const baseContent = "\ufeffНачало тот лес, тот дом, край\r\n";
  const head = baseContent.replace("Начало", "Утро").replace("край", "горизонт");
  const content = baseContent.replace("тот дом", "этот дом");
  expect(mergeSuggestions(head, [{ baseContent, content }])).toBe(head.replace("тот дом", "этот дом"));
});

it("keeps the current Markdown spelling when locating a repeated word", () => {
  const baseContent = "\ufeffStart *the river*, then the middle and the end.\r\n";
  const head = baseContent.replace("Start *the river*", "A longer __the river__").replace("end.", "finish!");
  const content = baseContent.replace("the middle", "one middle");
  expect(mergeSuggestions(head, [{ baseContent, content }])).toBe(head.replace("the middle", "one middle"));
});

it.each([
  ["Start the middle and the end", "Begin my middle and the finish"],
  ["Start the middle and the end", "Begin the middle and the end\n\nStart the middle and the finish"],
])("rejects a conflicting or duplicated target in %s", (baseContent, head) => {
  const content = baseContent.replace("the middle", "one middle");
  expect(() => mergeSuggestions(head, [{ baseContent, content }])).toThrow(expect.objectContaining({ status: 409 }));
});

it.each([
  ["---  \r\n", "---\t\r\n", "Body  \r\n"],
  ["---\r\n\r\n", "---\r\n", ""],
  ["---\r\n# Shared\r\n", "---", ""],
])("merges matching first frontmatter envelopes byte for byte (%j)", (opening, close, body) => {
  const baseContent = "\ufeff" + body;
  const start = "\ufeff" + opening;
  const end = close + body;
  const labels = 'tags: ["A"]\r\n';
  const field = "version: '1' # quoted\r\n";
  const a = { baseContent, content: start + labels + end };
  const b = { baseContent, content: start + field + end };
  for (const order of [
    [a, b],
    [b, a],
  ]) {
    expect(mergeSuggestions(baseContent, order)).toBe(start + field + labels + end);
  }
});

it("rejects competing first comments or labels in either order", () => {
  const baseContent = "Body",
    start = "---\n# One\n",
    end = "---\nBody";
  const a = { baseContent, content: start + "tags: [A]\n" + end };
  for (const content of ["---\n# Two\nversion: 1\n" + end, start + "tags: [B]\n" + end]) {
    const b = { baseContent, content };
    for (const order of [
      [a, b],
      [b, a],
    ])
      expect(() => mergeSuggestions(baseContent, order)).toThrow(expect.objectContaining({ status: 409 }));
  }
});

it("maps a verified legacy quote past a BOM that changed heading syntax", () => {
  const source = "\ufeff# Title\n\nA lasting example";
  const codec = reviewCodec();
  try {
    for (const original of [source, source + "\n\nAnother lasting example"]) {
      const doc = inspectWikiSource(codec, original);
      let from = 0;
      doc.descendants((node, at) => {
        if (!from && node.text?.includes("lasting")) from = at + node.text.indexOf("lasting");
      });
      const anchor = { revision: 1, from, to: from + 7, quote: "lasting" };
      for (const content of [original, original.replace("\ufeff", "\ufeff---\ntags: [A]\n---\n")]) {
        const result = resolveAnchors({ content, revision: 2 })(anchor, original);
        if (original === source) expect(result).toMatchObject({ from: 10, to: 17, format: "body-v1" });
        else expect(result).toBeNull();
      }
    }
  } finally {
    codec.destroy();
  }
});

it("keeps a shared comment-only first header with no body", () => {
  const baseContent = "",
    start = "---\n# shared\n",
    close = "---";
  const tags = { baseContent, content: start + "tags: [QA]\n" + close };
  const emptyHeader = { baseContent, content: start + close };
  for (const order of [
    [tags, emptyHeader],
    [emptyHeader, tags],
  ]) {
    expect(mergeSuggestions(baseContent, order)).toBe(tags.content);
  }
});

it("keeps literal scalar text distinct from a frontmatter comment and refuses malformed headers", () => {
  const baseContent = "Body",
    close = "---\nBody";
  const tags = { baseContent, content: "---\n  # shared\ntags: [A]\n" + close };
  for (const content of ["---\nversion: |\n  # shared\n" + close, "---\nversion: 1\nversion: 2\n" + close]) {
    const other = { baseContent, content };
    for (const order of [
      [tags, other],
      [other, tags],
    ])
      expect(() => mergeSuggestions(baseContent, order)).toThrow();
  }
});

it("conflicts when a concurrent proposal removes the header that would receive the labels", () => {
  const baseContent = "---\nversion: 1\n---\nBody";
  const label = {
    baseContent,
    content: baseContent.replace("version: 1", "version: 1\ntags: [A]"),
  };
  expect(() => mergeSuggestions("Body", [label])).toThrow(expect.objectContaining({ status: 409 }));
});

it.each([false, true])(
  "keeps a body example out of the header when accepting changes (remove first: %s)",
  (removeFirst) => {
    const baseContent = "\ufeff---\r\nversion: 1\r\n---\r\nBody\r\n";
    const plain = "\ufeffBody\r\n";
    const example = baseContent.replace("Body", "---\r\ntags: [Example]\r\n---\r\nBody");
    const [head, content] = removeFirst ? [plain, example] : [example, plain];
    expect(() => mergeSuggestions(head, [{ baseContent, content }])).toThrow(expect.objectContaining({ status: 409 }));
  },
);
