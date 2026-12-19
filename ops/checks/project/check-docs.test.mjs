import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("guide links cannot depend on working files, even when those files exist locally", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "wiki-guides-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync(new URL("../../../.github/ISSUE_TEMPLATE", import.meta.url), join(cwd, ".github/ISSUE_TEMPLATE"), {
    recursive: true,
  });
  mkdirSync(join(cwd, "docs"));
  const header = `---
title: Guide
description: Test
status: ACTIVE
version: 1
date: 2026-12-15
reason: Test
tags: [wiki]
---
# Guide

`;
  function check(body, failure) {
    writeFileSync(join(cwd, "docs/index.md"), `${header}${body}\n`);
    const result = spawnSync(process.execPath, [join(import.meta.dirname, "check-docs.mjs")], {
      cwd,
      encoding: "utf8",
    });
    if (result.error) throw result.error;
    assert.equal(result.status, failure ? 1 : 0, `${body}\n${result.stderr}`);
    if (failure) assert.match(result.stderr, failure);
  }

  writeFileSync(join(cwd, "docs/image.png"), "fixture");
  writeFileSync(join(cwd, "docs/image,2.png"), "fixture");
  check('<a href=index.md>Guide</a> <img src=image.png alt="2 > 1"> <source srcset=image.png>');
  check('<source srcset="image.png?resize=480,320"> <source srcset="image,2.png">');
  check("<img src=missing.png>", /missing missing.png/);
  check('<source srcset="image.png, ../output/draft.png">', /one URL per srcset/);
  check("[Working notes](../.work/draft.md)", /link to working material/);
  check('<a href="../output/draft.md">Draft</a>', /link to working material/);
  check("<img alt='2 > 1' src='../&#46;work/draft.png'>", /link to working material/);
  check("<noscript>\n<img src=../output/file.png>\n</noscript>", /link to working material/);
  check("<div>\n<template><a href=../.work/draft.md>Draft</a></template>\n</div>", /link to working material/);
  check("<video src=../output/clip.mp4></video>", /link to working material/);
  check("<video controls src=missing.mp4></video>", /missing missing.mp4/);
  check("<audio src=../.work/clip.mp3></audio>", /link to working material/);
  for (const present of [false, true]) {
    if (present) {
      for (const dir of [".work", "output"]) {
        mkdirSync(join(cwd, dir));
        writeFileSync(join(cwd, dir, "draft.png"), "fixture");
      }
      writeFileSync(join(cwd, ".work/draft.md"), "fixture");
      check("<a href=../.WORK/draft.md>Draft</a>", /link to working material/);
      check("<img src=../OUTPUT/draft.png>", /link to working material/);
    }
    check("<a href=../.work/draft.md>Draft</a>", /link to working material/);
    check('<img src=../output/draft.png alt="Draft">', /link to working material/);
    check("<picture><source srcset=../.work/draft.png></picture>", /link to working material/);
  }
});
