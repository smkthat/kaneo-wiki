import { expect, it } from "vitest";
import { parseWikiLinks, transformWikiLinks } from "../scripts/wiki-links.mjs";

it("rewrites two adjacent native tags in a single HTML node and preserves intervening bytes", () => {
  const first = '<kaneo-attachment url="/api/wiki/assets/a" filename="A" />';
  const second = "<kaneo-attachment filename='B' url='/api/wiki/assets/b' />";
  const source = `${first}\r\n  ${second}`;
  expect(parseWikiLinks(source).map((link) => source.slice(link.start, link.end))).toEqual([
    "/api/wiki/assets/a",
    "/api/wiki/assets/b",
  ]);
  const resolve = (href: string) => href.replace("/api/wiki/assets", "../files");
  expect(transformWikiLinks(source, resolve)).toBe(source.replaceAll("/api/wiki/assets", "../files"));
  expect(transformWikiLinks(source, resolve, { attachmentAsMarkdown: true })).toBe(
    "[A](<../files/a>)\r\n  [B](<../files/b>)",
  );
  expect(parseWikiLinks(`${first}\n<div>opaque</div>\n${second}`)).toEqual([]);
});

it("rewrites referenced destinations without touching other identical Markdown bytes", () => {
  const local = "/api/wiki/assets/a";
  const source = [
    `- [label ${local}](<${local}> "title ${local}")`,
    "![image][ID]",
    `[id]: <${local}> "caption"`,
    `[unused]: ${local}`,
    `<kaneo-attachment filename="A &amp; B" url="${local}" />`,
    `<widget url="${local}"/>`,
    local,
    `\`[ignored](${local})\``,
    `~~~md\n[ignored](${local})\n~~~`,
  ].join("\r\n\r\n");
  const links = parseWikiLinks(source);
  expect(links.map((entry) => source.slice(entry.start, entry.end))).toEqual([local, local, local]);
  const result = transformWikiLinks(source, () => "../file", {
    links,
    attachmentAsMarkdown: true,
  });
  expect(result).toBe(
    source
      .replace(`(<${local}>`, "(<../file>")
      .replace(`[id]: <${local}>`, "[id]: <../file>")
      .replace(`<kaneo-attachment filename="A &amp; B" url="${local}" />`, "[A & B](<../file>)"),
  );
  const imported = transformWikiLinks(source, () => "/new");
  expect(imported).toContain('<kaneo-attachment filename="A &amp; B" url="/new" />');
});
