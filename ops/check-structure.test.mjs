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

test("the SDK UI entry point belongs to the web layer", () => {
  for (const source of [
    'import { Button } from "@kaneo/plugin-sdk/ui"',
    'export { Button } from "@kaneo/plugin-sdk/ui"',
    'const ui = import("@kaneo/plugin-sdk/ui")',
  ]) {
    for (const layer of ["shared", "server"]) {
      assert.deepEqual(checkFile(`src/${layer}/a.ts`, source), [`${layer} imports @kaneo/plugin-sdk/ui`]);
    }
    assert.deepEqual(checkFile("src/web/a.ts", source), []);
  }
});

test("type imports, parenthesized lazy loads and platform SDK imports respect layer boundaries", () => {
  for (const [file, text] of [
    ["src/shared/a.ts", 'export type Scope = import("../server/store/db.js").Scope'],
    ["src/shared/a.ts", 'export const lazy = () => import(("../server/store/db.js"))'],
    ["src/web/a.ts", 'export { defineServer } from "@kaneo/plugin-sdk/server"'],
    ["src/server/a.ts", 'import { useT } from "@kaneo/plugin-sdk/web"'],
    ["src/shared/a.ts", "export const lazy = () => import(`../web/b.js`)"],
  ])
    assert.equal(checkFile(file, text).length, 1, text);
  assert.deepEqual(checkFile("src/server/a.ts", 'export type Pool = import("pg").Pool'), []);
  assert.deepEqual(checkFile("src/web/a.ts", 'import { usePluginApi } from "@kaneo/plugin-sdk/web"'), []);
  assert.deepEqual(checkFile("src/web/a.ts", 'import(("../shared/x.js"))'), []);
});

test("Wiki components must use the typed translator instead of reaching for the SDK hook", () => {
  const text = 'import { useT as useRaw, usePluginApi } from "@kaneo/plugin-sdk/web"';
  assert.match(checkFile("src/web/component.tsx", text)[0], /useWikiT/);
  assert.deepEqual(checkFile("src/web/hooks/use-wiki-t.ts", text), []);
  assert.deepEqual(checkFile("src/web/component.tsx", 'import { usePluginApi } from "@kaneo/plugin-sdk/web"'), []);
});

test("SDK namespaces and star exports cannot bypass the typed translator", () => {
  const file = "src/web/component.tsx";
  for (const source of [
    'import * as SDK from "@kaneo/plugin-sdk/web"; SDK.useT()("typo");',
    'export * from "@kaneo/plugin-sdk/web"',
    'export * as SDK from "@kaneo/plugin-sdk/web"',
    'export {useT as raw} from "@kaneo/plugin-sdk/web"',
    'const SDK = await import("@kaneo/plugin-sdk/web"); SDK.useT()("typo");',
  ])
    assert.match(checkFile(file, source)[0], /useWikiT/);
  assert.deepEqual(checkFile(file, 'import type * as SDK from "@kaneo/plugin-sdk/web"'), []);
});
