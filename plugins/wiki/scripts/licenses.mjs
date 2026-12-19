import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sha256 } from "./license-inputs.mjs";
import { installMetadata } from "./install-manifest.mjs";
import { migrationName } from "./migration-name.mjs";

const root = dirname(import.meta.dirname);
const notices = "THIRD_PARTY_NOTICES.txt";
const read = (file) => readFileSync(resolve(root, file));
const text = (file) =>
  read(file)
    .toString()
    .replace(/[ \t]+$/gm, "")
    .trim();
const list = (dir) => readdirSync(resolve(root, dir)).sort();
const vite = import.meta.resolve("vite");
const virtual = new Map([
  ["\0rolldown/runtime.js", createRequire(vite).resolve("rolldown")],
  ["__vite-optional-peer-dep:pg-native:pg", fileURLToPath(vite)],
]);

// Walk past nested package.json files that only set "type": "module".
function packageDir(id) {
  const path = virtual.get(id) ?? id;
  assert(isAbsolute(path) && existsSync(path), `Unreviewed module: ${id}`);
  for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) {
    const file = join(dir, "package.json");
    if (!existsSync(file)) continue;
    const pkg = JSON.parse(text(file));
    if (pkg.name && pkg.version) return dir;
  }
  throw new Error(`Cannot identify the package for ${id}`);
}

function inventory() {
  const packages = new Map();
  assert.deepEqual(
    JSON.parse(text("dist/install.json")),
    installMetadata(read("dist/migrate.mjs")),
    "Rebuild stale installer metadata",
  );
  const files = ["dist/index.d.ts", "dist/openapi.json", "dist/install.json"];
  for (const target of ["server", "web", "migrator", "document-backfill", "label-reconcile"]) {
    const data = JSON.parse(text(`.cache/licenses-${target}.json`));
    assert(data.modules.length && Object.keys(data.files).length, `Missing ${target} inputs`);
    for (const [file, hash] of Object.entries(data.files)) {
      const name = relative(root, file);
      assert(/^dist\/.+\.(m?js|css)$/.test(name), `Review new asset: ${name}`);
      assert.equal(sha256(read(file)), hash, `Rebuild stale output: ${name}`);
      files.push(name);
    }
    for (const id of data.modules) {
      const dir = packageDir(id);
      if (dir === root) continue;
      if (!packages.has(dir)) packages.set(dir, { targets: new Set(), modules: new Set() });
      packages.get(dir).targets.add(target);
      packages.get(dir).modules.add(relative(dir, id));
    }
  }
  return { packages, files };
}

// Module IDs cover entire files. Keep separate credits for the sources named inside them.
function embeddedCredits(name, modules) {
  if (name === "linkifyjs" && modules.has("dist/linkify.mjs"))
    return [
      "Linkify's top-level domain list comes from IANA: https://data.iana.org/TLD/tlds-alpha-by-domain.txt",
      "stringToArray adapts core-js internals/string-multibyte.js (MIT), revision 2d69cf5f99ab3ea3463c395df81e5a15b68f49d9.",
      text("scripts/licenses/core-js.txt"),
    ];
  if (name === "highlight.js" && modules.has("es/languages/wasm.js"))
    return [
      "The WebAssembly number and math operation patterns are adapted from Prism (MIT).",
      text("scripts/licenses/prism.txt"),
    ];
  if (name === "pg" && modules.has("lib/utils.js"))
    return [
      "escapeIdentifier and escapeLiteral were ported from PostgreSQL 9.2.4, src/interfaces/libpq/fe-exec.c.",
      "Portions Copyright (c) 1996-2012, PostgreSQL Global Development Group\nPortions Copyright (c) 1994, Regents of the University of California",
      text("scripts/licenses/postgresql.txt"),
    ];
  if (name === "katex" && modules.has("dist/katex.mjs"))
    return [
      "KaTeX adapted hyphenate and escape from React under the Apache License, Version 2.0.\nCopyright 2013-2014 Facebook, Inc.",
      text("scripts/licenses/react-apache.txt"),
    ];
  if (name === "micromark-util-html-tag-name" && modules.has("index.js"))
    return [
      "The HTML tag lists follow the CommonMark Spec by John MacFarlane. Compared with 0.30, the arrays add search and omit source. They match 0.31.2.\nhttps://spec.commonmark.org/0.30/#html-blocks\nhttps://spec.commonmark.org/0.31.2/#html-blocks\nSpecification: https://creativecommons.org/licenses/by-sa/4.0/",
    ];
  if (name === "zod" && modules.has("v4/core/regexes.js"))
    return [
      "Sources for Zod's adapted validation patterns:",
      "ISO 8601: Brock Adams, answer to “Regex to match an ISO 8601 datetime string”, Stack Overflow, https://stackoverflow.com/a/3143231\nZod added calendar and leap-year checks.\nOriginal answer: https://creativecommons.org/licenses/by-sa/2.5/",
      "Base64: Zod cites “Determine if string is in base64 using JavaScript” on Stack Overflow. Its initial pattern matches Anders Tornblad's answer, https://stackoverflow.com/a/7874175\nThe current pattern uses noncapturing groups and explicitly accepts empty input.\nOriginal answer: https://creativecommons.org/licenses/by-sa/3.0/",
      "E.164: Regular Expressions Cookbook by Jan Goyvaerts and Steven Levithan, https://blog.stevenlevithan.com/archives/validate-phone-number#r4-3\nZod disallows spaces and requires a nonzero first digit.",
    ];
  return [];
}

function licenseText(dir, name, key, packages) {
  const from = (file) => text(join(dir, file));
  const names = list(dir).filter((file) => /^(licen[cs]e|notice|copying|third[-_]party|authors)/i.test(file));
  const parts = names.map(from);
  if (name === "vite") return from("LICENSE.md").split("# Licenses of bundled dependencies")[0].trim();
  if (["pg-types@2.2.0", "pgpass@1.0.5"].includes(key)) {
    parts.push(
      from("README.md")
        .split(/^## license$/im)[1]
        .trim(),
    );
  }
  if (key === "is-emoji-supported@0.0.5") parts.push(text("scripts/licenses/is-emoji-supported.txt"));
  if (
    [
      "@aws-sdk/credential-provider-http@3.972.91",
      "@aws-sdk/credential-provider-login@3.972.96",
      "@aws-sdk/nested-clients@3.998.7",
    ].includes(key)
  ) {
    // The monorepo's root LICENSE also ships with @aws-sdk/core.
    const sdk = [...packages.keys()].find((path) => path.endsWith("/@aws-sdk/core"));
    parts.push(text(join(sdk, "LICENSE")));
  }
  if (name === "@kaneo/plugin-sdk") parts.push(from("../../LICENSE"));
  if (name === "rolldown") {
    assert.equal(key, "rolldown@1.1.8", "Review the upstream THIRD-PARTY-LICENSE");
    parts.push(text("scripts/licenses/rolldown.txt"));
  }
  if (name === "@tiptap/extension-emoji") {
    assert.equal(key, "@tiptap/extension-emoji@3.32.0", "Review generated emoji data in src/generate.ts");
    const emoji = createRequire(join(dir, "package.json")).resolve("emojibase-data/package.json");
    parts.push(
      "Emojibase data",
      text(join(dirname(emoji), "LICENSE")),
      "emoji-datasource metadata",
      text("scripts/licenses/emoji-data.txt"),
      text("scripts/licenses/unicode.txt"),
    );
  }
  if (name === "@smithy/core") {
    assert.equal(key, "@smithy/core@3.42.0", "Review the upstream Smithy NOTICE");
    parts.push("Smithy Typescript\nCopyright 2019 Amazon.com, Inc. or its affiliates. All Rights Reserved.");
  }
  if (name === "@aws/lambda-invoke-store") {
    assert.equal(key, "@aws/lambda-invoke-store@0.3.0", "Review the upstream Lambda NOTICE");
    parts.push("Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.");
  }
  // These source headers differ from the copyright lines in the package licenses.
  if (name === "pg-connection-string") parts.push(from("index.js").match(/^\/\/Parse method.*?\/\/MIT License/ms)[0]);
  if (name === "split2") parts.push(from("index.js").split("*/")[0].slice(2).trim());
  if (name === "marked")
    parts.push(
      from("lib/marked.esm.js")
        .match(/^.*Copyright .*$/gm)
        .join("\n"),
    );
  return [...parts, ...embeddedCredits(name, packages.get(dir).modules)].join("\n\n");
}

function fonts() {
  const dir = "node_modules/katex/dist/fonts";
  const names = list(dir).filter((name) => name.endsWith(".woff2"));
  const bytes = names.map((name) => read(join(dir, name)));
  const css = text("dist/web/index.css");
  const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((match) => sha256(match[1])).sort();
  assert.deepEqual(
    urls,
    bytes.map((data) => sha256(`data:font/woff2;base64,${data.toString("base64")}`)).sort(),
    "Review changed or additional CSS assets",
  );
  const hash = sha256(Buffer.concat(names.flatMap((name, i) => [Buffer.from(name), bytes[i]])));
  assert.equal(
    hash,
    "254c879d05661407a7d62a2330ac1bc37aac030b068b7ecfa7e46ef88b633726",
    "Review KaTeX font metadata and reserved names before updating this digest",
  );
  const families = [...new Set(names.map((name) => name.split("-")[0]))];
  return `KaTeX fonts (web, unmodified embedded WOFF2)
${names.join("\n")}

Copyright (c) 2009-2010, Design Science, Inc. (<www.mathjax.org>)
Copyright (c) 2014-2018 Khan Academy (<www.khanacademy.org>),
with Reserved Font Names ${families.join(", ")}.

${text("scripts/licenses/OFL-1.1.txt")}`;
}

function render(packages) {
  const grants = new Map([
    ["MIT", /permission is hereby granted/i],
    ["ISC", /permission to use, copy/i],
    ["Apache-2.0", /apache license version 2\.0/i],
    ["BSD-3-Clause", /redistribution and use in source and binary forms/i],
  ]);
  const groups = new Map();
  for (const [dir, { targets }] of packages) {
    const { name, version, license } = JSON.parse(text(join(dir, "package.json")));
    const key = `${name}@${version}`;
    const body = licenseText(dir, name, key, packages);
    assert(grants.get(license)?.test(body.replace(/\s+/g, " ")), `Review missing or unknown license for ${key}`);
    if (!groups.has(body)) groups.set(body, []);
    groups.get(body).push(`${key} (${license}) [${[...targets].join(", ")}]`);
  }
  const sections = [...groups].map(([body, labels]) => `${labels.sort().join("\n")}\n\n${body}`).sort();
  const body = [
    "Kaneo Wiki third-party notices\n\nJavaScript and CSS inputs were bundled and transformed by Kaneo Wiki.\nPackage license labels come from package.json. Additional notices follow each group.",
    ...sections,
    fonts(),
  ].join("\n\n------------------------------------------------------------\n\n");
  return `${body}\n`;
}

function checkArchive(archive, files) {
  const tar = (flags, ...args) =>
    execFileSync("tar", [flags, resolve(archive), ...args], { maxBuffer: 32 * 1024 * 1024 });
  const members = tar("-tzf").toString().trim().split("\n");
  const migrations = list("migrations").map((file) => `migrations/${migrationName(file)}`);
  const expected = ["package.json", "README.md", "LICENSE", notices, ...files, ...migrations];
  assert.deepEqual(
    [...members].sort(),
    expected.map((file) => `package/${file}`).sort(),
    "Review missing or unexpected archive members",
  );
  // pnpm rewrites the manifest. Compare all other files byte for byte.
  for (const file of expected) {
    const packed = tar("-xOzf", `package/${file}`);
    if (file === "package.json") assert.equal(JSON.parse(packed).license, "MIT");
    else assert(packed.equals(read(file)), `Packed ${file} differs from this build`);
  }
}

const [mode, archive, ...rest] = process.argv.slice(2);
assert(
  !rest.length && (mode === "--check" || (mode === "--write" && !archive)),
  "Usage: node plugins/wiki/scripts/licenses.mjs --check [archive.tgz] | --write",
);
const { packages, files } = inventory();
const upstream = "Copyright (c) 2024 Andrej Acevski\n";
assert(text("LICENSE").includes(upstream), "Missing upstream MIT notice");
assert(text("../../LICENSE").includes("Copyright (c) 2026 smkthat"), "Missing project MIT notice");
assert.equal(text("LICENSE").replace(upstream, ""), text("../../LICENSE"));
const output = render(packages);
if (mode === "--write") writeFileSync(join(root, notices), output);
assert(read(notices).toString() === output, `Stale ${notices}. Review changes and run licenses.mjs --write.`);
if (archive) checkArchive(archive, files);
console.log(`Verified ${packages.size} package notices and KaTeX fonts${archive ? ` in ${archive}` : ""}.`);
