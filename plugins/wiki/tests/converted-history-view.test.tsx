// @vitest-environment jsdom
/** Keep converted history visual while downloading the byte-exact historical original. */
import { expect, it, vi } from "vitest";
import { api, click, initial, render } from "./material-history-fixture.js";

it("downloads the original from single, visual comparison and source comparison views", async () => {
  const source =
    '\uFEFF---\r\ncustom: original\r\n---\r\n:::wiki {"type":"wikiEntityCard","attrs":{"kind":"task","id":"t1"}}\r\n';
  const canonical = "![[task:t1]]";
  const createdAt = initial.updatedAt;
  api.get.mockResolvedValue([
    { ...initial, content: canonical, convertedFrom: 1, originalContent: source, createdAt, authorId: null },
    { ...initial, content: canonical, revision: 1, originalContent: source, createdAt },
  ]);
  const create = vi.fn<(blob: Blob) => string>(() => "blob:original");
  const NativeURL = URL;
  vi.stubGlobal(
    "URL",
    class extends NativeURL {
      static createObjectURL = create;
      static revokeObjectURL = vi.fn();
    },
  );
  const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    await render();
    await click("Revision 1");
    expect(document.querySelector(".wiki-history-body")?.textContent).toContain(canonical);
    expect(document.body.textContent).toContain("Automatic Markdown conversion");
    await click("Download original Markdown");
    await click("Compare");
    await click("Download original Markdown");
    await click("Compare Markdown source");
    await click("Download original Markdown");
    expect(create).toHaveBeenCalledTimes(3);
    for (const [blob] of create.mock.calls) {
      const bytes = await new Promise<ArrayBuffer>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.readAsArrayBuffer(blob);
      });
      expect(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)).toBe(source);
    }
  } finally {
    anchorClick.mockRestore();
  }
});
