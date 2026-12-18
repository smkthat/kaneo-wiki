import postcss from "postcss";

/** Scope vendor math styles and font families without changing rendered math. @param {string} css */
export function scopeMathStyles(css) {
  const root = postcss.parse(css);
  let resets = 0;
  root.walkRules((rule) => {
    rule.selectors = rule.selectors.map((selector) => {
      if (selector === "body") {
        if (
          rule.nodes.length !== 1 ||
          rule.nodes[0].type !== "decl" ||
          rule.nodes[0].prop !== "counter-reset" ||
          rule.nodes[0].value !== "katexEqnNo mmlEqnNo"
        ) {
          throw new Error("Unexpected global KaTeX body rule");
        }
        resets++;
        return ".wiki-editor-prose";
      }
      if (!selector.startsWith(".katex")) throw new Error(`Unexpected KaTeX selector: ${selector}`);
      return `.wiki-editor-prose ${selector}`;
    });
  });
  root.walkDecls((declaration) => {
    if (declaration.prop === "font" || declaration.prop === "font-family") {
      declaration.value = declaration.value.replace(/\bKaTeX_/g, "WikiKaTeX_");
    }
  });
  if (resets !== 1) throw new Error("Expected one KaTeX equation counter reset");
  return root.toString();
}

/** Verify the shipped CSS, after bundling and minification. @param {string} css */
export function assertMathIsolation(css) {
  const root = postcss.parse(css);
  let fonts = 0;
  let counters = 0;
  root.walkRules((rule) => {
    for (const selector of rule.selectors) {
      if (/(?:^|[\s>+~,(])body\b/.test(selector)) throw new Error(`Global body selector: ${selector}`);
      if (/\.katex(?:\b|-)/.test(selector) && !selector.includes(".wiki-editor-prose"))
        throw new Error(`Unscoped math selector: ${selector}`);
    }
  });
  root.walkAtRules("font-face", (rule) => {
    rule.walkDecls("font-family", (declaration) => {
      if (/\bKaTeX_/.test(declaration.value)) throw new Error("Shared KaTeX font face");
      if (declaration.value.includes("WikiKaTeX_")) fonts++;
    });
  });
  root.walkDecls((declaration) => {
    if ((declaration.prop === "font" || declaration.prop === "font-family") && /\bKaTeX_/.test(declaration.value))
      throw new Error("Shared KaTeX font reference");
    if (declaration.prop === "counter-reset" && declaration.value.includes("katexEqnNo")) {
      if (declaration.parent?.type !== "rule" || declaration.parent.selector !== ".wiki-editor-prose")
        throw new Error("Unscoped equation counters");
      counters++;
    }
  });
  if (fonts < 12 || counters !== 1) throw new Error("Missing isolated math fonts or equation counters");
}
