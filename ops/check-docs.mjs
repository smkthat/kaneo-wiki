import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import GithubSlugger from "github-slugger";
import { load } from "js-yaml";
import MarkdownIt from "markdown-it";
import { parseFragment } from "parse5";

const md = new MarkdownIt({ html: true });
const files = globSync(["*.md", "docs/**/*.md", ".github/PULL_REQUEST_TEMPLATE.md"]);
for (const name of ["config", "bug", "change"]) {
  const file = `.github/ISSUE_TEMPLATE/${name}.yml`;
  const form = load(readFileSync(file, "utf8"));
  if (name === "config") {
    assert.equal(form.blank_issues_enabled, false);
    for (const link of form.contact_links) assert.equal(new URL(link.url).protocol, "https:");
  } else {
    const fields = form.body.filter((item) => item.type !== "markdown");
    assert(form.name && form.description && fields.length > 0, file);
    assert.equal(new Set(fields.map((item) => item.id)).size, fields.length, file);
    for (const item of fields) assert(item.id && item.attributes.label, file);
  }
}
const anchors = new Map();
const links = [];
const overview = new Map([
  ["README.md", "en"],
  ["README.ru.md", "ru"],
]);
const media = new Map();
function collectHtmlLinks(file, html) {
  let titles = 0;
  const nodes = [...parseFragment(html, { scriptingEnabled: false }).childNodes];
  for (const node of nodes) {
    if (node.tagName === "h1") titles++;
    // Template descendants live in a separate document fragment.
    for (const child of node.content?.childNodes ?? node.childNodes ?? []) nodes.push(child);
    for (const { name, value } of node.attrs ?? []) {
      if (!["href", "src", "srcset"].includes(name)) continue;
      const url = value.trim();
      if (name === "srcset") assert(url && !/\s|^,|,$/.test(url), `${file}: use one URL per srcset`);
      links.push({ file, url });
    }
  }
  return titles;
}

for (const file of files) {
  const source = readFileSync(file, "utf8");
  const locale = overview.get(file);
  const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source);
  if (locale) {
    assert.doesNotMatch(source, /^(?:<!--\s*)?---\r?\n/, `${file}: omit frontmatter`);
    media.set(locale, new Set());
  } else if (file === "docs/features/README.md" || file === "docs/features/README.ru.md") {
    assert(!header, `${file}: omit frontmatter from the feature catalog`);
  } else if (!file.startsWith(".github/")) {
    assert(header, `${file}: missing frontmatter`);
    const meta = load(header[1]);
    for (const key of ["title", "description", "status", "version", "date", "reason", "tags"]) {
      assert(String(meta[key] ?? "").trim(), `${file}: missing ${key}`);
    }
    assert(Array.isArray(meta.tags) && meta.tags.length > 0, `${file}: missing tags`);
  }
  const tokens = md.parse(source.slice(header?.[0].length ?? 0), {});
  const slugger = new GithubSlugger();
  const ids = new Set();
  anchors.set(file, ids);
  let titles = 0;
  for (const [i, token] of tokens.entries()) {
    if (token.type === "heading_open") {
      if (token.tag === "h1") titles++;
      ids.add(slugger.slug(tokens[i + 1].children.map((t) => t.content).join("")));
    }
    for (const t of [token, ...(token.children ?? [])]) {
      if (t.type === "html_inline" || t.type === "html_block") {
        titles += collectHtmlLinks(file, t.content);
      }
      const url = t.attrGet("href") ?? t.attrGet("src");
      if (url !== null) links.push({ file, url });
    }
  }
  if (locale || header) assert.equal(titles, 1, `${file}: expected one H1`);
}
for (const { file, url } of links) {
  if (/^https?:\/\//.test(url)) {
    new URL(url);
    continue;
  }
  const [pathWithQuery, fragment] = url.split("#");
  const path = decodeURIComponent(pathWithQuery.split("?")[0]);
  const anchor = fragment && decodeURIComponent(fragment);
  const target = path ? relative(".", resolve(dirname(file), path)) : file;
  assert(!/^(?:\.work|output)(?:[\\/]|$)/i.test(target), `${file}: link to working material ${url}`);
  const locale = overview.get(file);
  if (locale && target.startsWith("docs/assets/readme/") && /\.(?:webp|mp4)$/i.test(target)) {
    const prefix = `docs/assets/readme/${locale}/`;
    assert(target.startsWith(prefix), `${file}: wrong media language in ${url}`);
    media.get(locale).add(target.slice(prefix.length));
  }
  assert(!target.startsWith("..") && existsSync(target || "."), `${file}: missing ${url}`);
  if (anchor) assert(anchors.get(target)?.has(anchor), `${file}: missing heading ${url}`);
}
assert.deepEqual(media.get("en"), media.get("ru"), "Use matching media in both README languages");
console.log(`Checked metadata, headings and ${links.length} links across ${files.length} Markdown files.`);
