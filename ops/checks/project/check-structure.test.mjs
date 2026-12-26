/** Regression fixtures for Wiki source boundaries and line caps. */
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
    'import SDK = require("@kaneo/plugin-sdk/web"); SDK.useT()("typo");',
  ])
    assert.match(checkFile(file, source)[0], /useWikiT/);
  assert.deepEqual(checkFile(file, 'import type * as SDK from "@kaneo/plugin-sdk/web"'), []);
  assert.deepEqual(checkFile(file, 'import type SDK = require("@kaneo/plugin-sdk/web")'), []);
});

for (const [file, source, expected] of [
  ["src/web/a.ts", 'import { readFile } from "node:fs"', "web imports node:fs"],
  ["src/shared/a.ts", 'export * from "node:fs"', "shared imports node:fs"],
  ["src/domain/a.ts", 'import type { FileHandle } from "fs/promises"', "shared imports fs/promises"],
  ["src/web/a.ts", 'export type Handle = import("fs/promises").FileHandle', "web imports fs/promises"],
  ["src/web/a.ts", 'const db = import("pg")', "web imports pg"],
  ["src/domain/a.ts", 'export type Pool = import("pg").Pool', "shared imports pg"],
  ["src/web/a.ts", 'import "@aws-sdk/client-s3/runtimeConfig"', "web imports @aws-sdk/client-s3/runtimeConfig"],
  ["src/shared/a.ts", 'export { S3Client } from "@aws-sdk/client-s3"', "shared imports @aws-sdk/client-s3"],
  ["src/domain/a.ts", 'import "node:test"', "shared imports node:test"],
  ["src/web/fetchers/a.ts", 'export * from "../components/editor.js"', "web imports ../components/editor.js"],
  [
    "src/web/fetchers/review/a.ts",
    'export type Mutation = import(".././../lib/../hooks/use-mutation.js").Mutation',
    "web imports .././../lib/../hooks/use-mutation.js",
  ],
  ["src/web/fetchers/a.ts", "const ui = import((`../components/editor.js`))", "web imports ../components/editor.js"],
  [
    "src/web/fetchers/a.ts",
    'import type Hooks = require("../hooks/use-wiki-t.js");',
    "web imports ../hooks/use-wiki-t.js",
  ],
  [
    "src/web/fetchers/review/create-comment.ts",
    'import "../../../../../wiki/src/web/hooks/use-wiki-t.js"',
    "web imports ../../../../../wiki/src/web/hooks/use-wiki-t.js",
  ],
  ["src/web/a.ts", 'const db = import("pg" as const)', "web imports pg"],
  ["src/web/a.ts", 'const fs = import("node:fs" satisfies string)', "web imports node:fs"],
  ["src/web/fetchers/a.ts", 'const ui = import(("../components/editor.js")!)', "web imports ../components/editor.js"],
  ["src/web/a.ts", 'const storage = import(<string>"@aws-sdk/client-s3")', "web imports @aws-sdk/client-s3"],
]) {
  test(`${file} rejects ${source}`, () => {
    assert.deepEqual(checkFile(file, source), [expected]);
  });
}

test("boundary checks permit server adapters and approved browser and shared dependencies", () => {
  for (const [file, source] of [
    ["src/server/store/a.ts", 'import "node:fs"; import "fs/promises"; import "pg"; import "@aws-sdk/client-s3"'],
    ["src/server/store/a.ts", 'const fs = import(("node:fs" as const) satisfies string)'],
    ["src/web/a.ts", 'export { Button } from "@kaneo/plugin-sdk/ui"'],
    ["src/web/fetchers/a.ts", 'import type { Contract } from "../hooks/../../shared/contracts.js"'],
    ["src/web/fetchers/review/a.ts", 'export { load } from ".././pages.js"'],
    ["src/web/components/a.ts", 'import { useMutation } from "../hooks/use-mutation.js"'],
    ["src/shared/document/markdown.ts", 'import { createBaseExtensions } from "@local/kaneo-editor"'],
    ["src/domain/a.ts", 'import "pg-format"; import "@aws-sdk/client-s3-compatible"; import "fs-extra"; import "test"'],
    ["src/web/fetchers/a.ts", 'import "../hooks-extra/a.js"; import "../components-extra/a.js"'],
    ["src/web/fetchers/a.test.ts", 'import "node:fs"; import "../hooks/use-mutation.js"'],
    ["src/web/fetchers/a.ts", 'const ui = import("../components/" + view)'],
    ["src/web/fetchers/a.ts", 'const ui = import(("../components/" + view) as string)'],
    ["src/web/fetchers/a.ts", "namespace Types { export type Value = string; } import Value = Types.Value;"],
  ]) {
    assert.deepEqual(checkFile(file, source), [], `${file} allows ${source}`);
  }
});
