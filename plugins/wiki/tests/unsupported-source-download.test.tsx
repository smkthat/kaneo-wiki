// @vitest-environment jsdom
/** Keep unsupported historical notation recoverable as its exact source bytes. */
import { act } from "react";
import { expect, it, vi } from "vitest";
import { WikiEditor } from "../src/web/components/editor/wiki-editor.js";
import { setupEditorView } from "./wiki-editor-fixture.js";

const view = setupEditorView();
it("downloads unsupported revision Markdown with its original BOM, YAML and CRLF", async () => {
  const source =
    '\uFEFF---\r\ncustom: original\r\n---\r\n:::wiki {"type":"wikiEntityCard","attrs":{"kind":"task","id":"t1"}}\r\n';
  const create = vi.fn<(blob: Blob) => string>(() => "blob:source");
  const NativeURL = URL;
  vi.stubGlobal(
    "URL",
    class extends NativeURL {
      static createObjectURL = create;
      static revokeObjectURL = vi.fn();
    },
  );
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  try {
    await act(async () => {
      view.root.render(<WikiEditor value={source} editable={false} revision={7} />);
    });
    const button = view.host.querySelector<HTMLButtonElement>('button[aria-label="Download Markdown source"]');
    expect(button).not.toBeNull();
    if (!button) throw new Error("Missing unsupported-source recovery action");
    await act(async () => button.click());
    const blob = create.mock.calls[0]?.[0];
    if (!blob) throw new Error("Missing source download");
    const bytes = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(blob);
    });
    expect(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)).toBe(source);
    expect(click).toHaveBeenCalledTimes(1);
  } finally {
    click.mockRestore();
  }
});
