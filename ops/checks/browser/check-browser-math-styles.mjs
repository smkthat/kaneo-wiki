import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { assertMathIsolation } from "../../../plugins/wiki/scripts/math-styles.mjs";

// Standalone Chromium smoke of the exact bundled CSS and font bytes; no host changes.
const require = createRequire(new URL("../../../plugins/wiki/package.json", import.meta.url));
const katex = require("katex");
const css = await readFile(new URL("../../../plugins/wiki/dist/web/index.css", import.meta.url), "utf8");
assertMathIsolation(css);
const math = katex.renderToString("\\begin{equation}x^2+1=2\\end{equation}", { displayMode: true });
const browser = await chromium.launch({ headless: true, channel: process.env.WIKI_BROWSER_CHANNEL });
try {
  const page = await browser.newPage();
  await page.setContent(
    `<style>${css}</style><span class="katex" id="native">Native</span>${["editor", "reader", "history", "portal"].map((name) => `<section class="wiki-editor-prose" data-surface="${name}">${math}</section>`).join("")}`,
  );
  const result = await page.evaluate(async () => {
    await Promise.all([document.fonts.load("16px WikiKaTeX_Main"), document.fonts.load("italic 16px WikiKaTeX_Math")]);
    await document.fonts.ready;
    return {
      bodyReset: getComputedStyle(document.body).counterReset,
      nativeFamily: getComputedStyle(document.querySelector("#native")).fontFamily,
      mainLoaded: document.fonts.check("16px WikiKaTeX_Main"),
      mathLoaded: document.fonts.check("italic 16px WikiKaTeX_Math"),
      surfaces: [...document.querySelectorAll("[data-surface]")].map((surface) => ({
        name: surface.getAttribute("data-surface"),
        reset: getComputedStyle(surface).counterReset,
        family: getComputedStyle(surface.querySelector(".katex")).fontFamily,
        mathml: Boolean(surface.querySelector(".katex-mathml math")),
        htmlHidden: surface.querySelector(".katex-html").getAttribute("aria-hidden"),
        width: surface.querySelector(".katex-base, .base").getBoundingClientRect().width,
      })),
    };
  });
  assert.ok(!result.bodyReset.includes("katexEqnNo"));
  assert.ok(!result.nativeFamily.includes("WikiKaTeX"));
  assert.ok(result.mainLoaded && result.mathLoaded, "Packaged WOFF2 fonts load in Chromium");
  for (const surface of result.surfaces) {
    assert.equal(surface.reset, "katexEqnNo 0 mmlEqnNo 0");
    assert.ok(surface.family.includes("WikiKaTeX_Main"));
    assert.ok(surface.mathml && surface.htmlHidden === "true" && surface.width > 0);
  }
  console.log(JSON.stringify(result));
} finally {
  await browser.close();
}
