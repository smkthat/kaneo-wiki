import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { joinWikiSource, splitWikiSource } from "../src/domain/source-body.js";

import { header, body, card } from "./task-fixture.js";

describe("Wiki source boundary", () => {
  it.each(["\n", "\r\n"])("appends the first paragraph after a delimiter at EOF (%j)", (eol) => {
    const prefix = ["\uFEFF---", "tags: [QA]", "---"].join(eol);
    expect(joinWikiSource(prefix, "")).toBe(prefix);
    const source = joinWikiSource(prefix, "First");
    expect(source).toBe(prefix + eol + "First");
    expect(splitWikiSource(source).body).toBe("First");
  });
  it("retains the shared source and locates the body in UTF-16", () => {
    const source = header + body;
    expect(createHash("sha256").update(source).digest("hex")).toBe(
      "258f80dd92f3252fd463242da8ea4bb88fad7c5eac1ee1991166d5f80b36f9a5",
    );
    expect(splitWikiSource(source)).toEqual({
      kind: "header",
      prefix: header,
      body,
      bodyStart: 111,
    });
    expect(body.slice(1045, 1122)).toBe(card);
    expect(source.slice(1156, 1233)).toBe(card);
  });
  it.each([
    "---\nprose\n---\ntext",
    "---\n# a comment\nnull\n---\ntext",
    "---\ntags: [",
    "---\na: 1\na: 2\n---\ntext",
    "---\ntags: *missing\n---",
  ])("keeps ambiguous input opaque", (source) => {
    expect(splitWikiSource(source)).toEqual({
      kind: "ambiguous",
      prefix: source,
      body: "",
      bodyStart: source.length,
    });
  });
  it.each(["", "a\n---\nb", "~~~\n---\n~~~"])("keeps ordinary Markdown intact", (body) => {
    expect(splitWikiSource("\uFEFF" + body)).toEqual({
      kind: "plain",
      prefix: "\uFEFF",
      body,
      bodyStart: 1,
    });
  });
});
