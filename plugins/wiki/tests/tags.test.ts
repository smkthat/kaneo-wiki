import { expect, it } from "vitest";
import { readTags, patchTags } from "../src/domain/tags.js";

const prefix = "\uFEFF---\r\ntitle: '2024' # keep\r\nmeta:\r\n  tags: [nested]\r\n";
const body = "---\r\n\r\nhandwritten  🧭\r\n";
it("replaces a block sequence and removes only the owned entry", () => {
  const source = prefix + "'tags':\r\n  - Ops\r\n  - ' OPS '\r\n# retain\r\n" + body;
  expect(readTags(source)).toEqual(["Ops"]);
  const next = patchTags(source, ["Док", "true", 'A "quote"']);
  expect(readTags(next)).toEqual(["Док", "true", 'A "quote"']);
  expect(patchTags(next, [])).toBe(prefix + "# retain\r\n" + body);
});
it.each(["\n", "\r\n"])("preserves blank and commented headers (%j)", (eol) => {
  const source = ["---", "\t ", "  # first", "\t# second", "---", "Body"].join(eol);
  expect(readTags(source)).toEqual([]);
  expect(patchTags(patchTags(source, ["Ops"]), [])).toBe(source);
});

it("adds and removes a field without reserializing the envelope", () => {
  const source = prefix + body;
  expect(patchTags(patchTags(source, ["Ops"]), [])).toBe(source);
  expect(patchTags("\uFEFFhello\r\n", ["Ops"])).toBe('\uFEFF---\r\ntags: ["Ops"]\r\n---\r\nhello\r\n');
});
it.each(["tags: [12]", "tags: {}", "tags: true", "tags: *missing"])("refuses invalid %s", (field) => {
  const source = "---\n" + field + "\n---\nhello";
  expect(() => readTags(source)).toThrow();
  expect(() => patchTags(source, [])).toThrow();
});
it("retains explicit empty fields on read and removes them on explicit editing", () => {
  for (const value of ["[]", "", "null"]) {
    const source = "---\ntags: " + value + "\n---\nhello";
    expect(readTags(source)).toEqual([]);
    expect(patchTags(source, [])).toBe("---\n---\nhello");
  }
});
it("refuses to erase a comment inside the owned span", () => {
  expect(() => patchTags("---\ntags: [Ops] # keep\n---\n", [])).toThrow();
});
it.each(["C#", "#ops", "🧭 # ops", "'#", 'a\\"#'])(
  "retains %s while editing adjacent labels and allows removal",
  (name) => {
    const source = patchTags("Example", [name, "QA"]);
    expect(readTags(source)).toEqual([name, "QA"]);
    const next = patchTags(source, [name, "Review"]);
    expect(readTags(next)).toEqual([name, "Review"]);
    expect(readTags(patchTags(next, ["Review"]))).toEqual(["Review"]);
    expect(readTags(patchTags(source, ["Renamed", "QA"]))).toEqual(["Renamed", "QA"]);
  },
);
it("preserves comments outside an edited multiline list instead of dropping later values", () => {
  const source = "---\ntags:\n  - one\n  # keep\n  - two\nother: 1\n---\n";
  expect(() => patchTags(source, ["three"])).toThrow();
});
it("checks new plain-page headers against the same parser bounds as existing metadata", () => {
  expect(() =>
    patchTags(
      "Example",
      Array.from({ length: 200 }, (_, i) => String(i) + "a".repeat(480)),
    ),
  ).toThrow();
});
