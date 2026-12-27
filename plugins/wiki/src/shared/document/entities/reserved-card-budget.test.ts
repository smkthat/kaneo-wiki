/** Bound malformed-card work without changing which reserved standalone productions are rejected. */
import { performance } from "node:perf_hooks";
import { expect, it } from "vitest";
import { cardTokenizer } from "./markdown-syntax.js";

/** Classify only the expected validation error; unrelated tokenizer failures must fail the test. */
function interpretation(source: string) {
  try {
    return cardTokenizer.tokenize(source)?.type ?? "prose";
  } catch (error) {
    if (!(error instanceof RangeError) || error.message !== "Invalid or unsupported Wiki Markdown") throw error;
    return "reserved";
  }
}

it("keeps long non-standalone anchor candidates within a bounded tokenizer budget", () => {
  const source = "![[task:t1]]{#" + " ".repeat(64_000) + "\nx";
  const started = performance.now();
  expect(cardTokenizer.tokenize(source)).toBeUndefined();
  expect(performance.now() - started).toBeLessThan(1000);
});

it("preserves reserved-card boundaries for closed, incomplete and whitespace-only anchors", () => {
  const previous =
    /^ {0,3}!\[\[(user|task|page|project):([A-Za-z0-9_-]{1,256})\]\](?:\{#[^}\n]*\}?)?[\t ]*(?:\n(?=\n|$)|$)/;
  const valid = /^ {0,3}!\[\[task:t1\]\](?:\{#[A-Za-z0-9_-]{1,256}\})?[\t ]*(?:\n(?=\n|$)|$)/;
  for (const prefix of ["", " ", "   ", "    "])
    for (const anchor of [
      "",
      "{#",
      "{#}",
      "{#bad.id}",
      "{#bad id}",
      "{#bad.id",
      "{# }",
      "{#a}x",
      "{#a}}",
      "{#\t",
      "{#a\r",
    ])
      for (const suffix of ["", " ", "\t", "\n", "\n\n", "\nx", "\r\n"]) {
        const source = prefix + "![[task:t1]]" + anchor + suffix;
        const reserved = previous.test(source);
        expect(interpretation(source)).toBe(valid.test(source) ? "wikiEntityCard" : reserved ? "reserved" : "prose");
      }
});
