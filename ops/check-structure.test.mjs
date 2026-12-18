import test from "node:test";
import assert from "node:assert/strict";
import { checkFile } from "./check-structure.mjs";
test("line caps include comments and empty lines but ignore a final newline", () => {
  for (const [path, limit] of Object.entries({
    "src/a.tsx": 400,
    "src/server/a.ts": 450,
    "src/a.ts": 300,
    "tests/a.tsx": 600,
    "tests/integration/fixture.ts": 600,
    "src/web/a.test.ts": 600,
  })) {
    const lines = "// comment\r\n\r\n".repeat(limit / 2);
    assert.deepEqual(checkFile(path, lines), []);
    assert.match(checkFile(path, lines + "// extra")[0], new RegExp("limit of " + limit));
  }
});
test("shared code cannot depend on UI, server or platform adapters", () => {
  for (const [file, source] of [
    ["src/web/widget.tsx", 'export * from "../server/router"'],
    ["src/shared/document/a.ts", 'const x = import("../../web/lib")'],
    ["src/shared/review/ui.ts", 'import "react/jsx-runtime"'],
    ["src/web/a.ts", 'export {x} from "../server/b.js"'],
    ["src/domain/a.ts", 'import {x} from "../web/b.js"'],
    ["src/shared/a.ts", 'import type {X} from "react"'],
    ["src/shared/a.ts", 'import("pg")'],
    ["src/server/a.ts", 'import "../web/b.js"'],
  ]) {
    assert.equal(checkFile(file, source).length, 1);
  }
  assert.deepEqual(checkFile("src/web/a.ts", 'import "../shared/document/a.js"'), []);
});
