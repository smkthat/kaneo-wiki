// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import katex from "katex";
import { expect, it } from "vitest";
import {
	assertMathIsolation,
	scopeMathStyles,
} from "../scripts/math-styles.mjs";

it("scopes both equation counters to each Wiki math surface without changing accessible math", () => {
	const require = createRequire(import.meta.url);
	const source = readFileSync(
		require.resolve("katex/dist/katex.min.css"),
		"utf8",
	);
	const css = scopeMathStyles(source);
	expect(css).not.toMatch(/(?:^|})\s*body\s*\{/);
	expect(css).toContain(
		".wiki-editor-prose{counter-reset:katexEqnNo mmlEqnNo}",
	);
	expect(() => assertMathIsolation(css)).not.toThrow();
	expect(css).toContain(".wiki-editor-prose .katex");
	expect(css).toContain("WikiKaTeX_Main");
	const style = document.createElement("style");
	style.textContent = css;
	const surface = document.createElement("section");
	surface.className = "wiki-editor-prose";
	surface.innerHTML = katex.renderToString(
		"\\begin{equation}x=1\\end{equation}",
		{ displayMode: true },
	);
	document.head.append(style);
	document.body.append(surface);
	try {
		expect(getComputedStyle(document.body).counterReset).not.toContain(
			"katexEqnNo",
		);
		expect(getComputedStyle(surface).counterReset).toBe("katexEqnNo mmlEqnNo");
		expect(surface.querySelector(".katex-mathml math")).toBeTruthy();
		expect(
			surface.querySelector(".katex-html")?.getAttribute("aria-hidden"),
		).toBe("true");
		expect(surface.querySelector(".eqn-num")).toBeTruthy();
		const native = document.createElement("span");
		native.className = "katex";
		document.body.append(native);
		try {
			expect(
				getComputedStyle(surface.querySelector(".katex") as Element).fontFamily,
			).toContain("WikiKaTeX_Main");
			expect(getComputedStyle(native).fontFamily).not.toContain(
				"WikiKaTeX_Main",
			);
		} finally {
			native.remove();
		}
	} finally {
		style.remove();
		surface.remove();
	}
});

it("requires review if the locked vendor counter reset changes", () => {
	expect(() => scopeMathStyles(".katex{display:inline}")).toThrow(
		"Expected one KaTeX equation counter reset",
	);
});

it("rejects leaked packaged selectors and shared font families", () => {
	expect(() =>
		assertMathIsolation("body{counter-reset:katexEqnNo mmlEqnNo}"),
	).toThrow("Global body selector");
	expect(() => assertMathIsolation(".katex{display:inline}")).toThrow(
		"Unscoped math selector",
	);
	expect(() =>
		assertMathIsolation("@font-face{font-family:KaTeX_Main}"),
	).toThrow("Shared KaTeX font face");
});
