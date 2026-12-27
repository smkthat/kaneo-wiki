/** Mount the Wiki editor with synthetic host controls and a selectable locale. */
import type { ButtonProps, SeparatorProps, TextareaProps } from "@kaneo/plugin-sdk/ui";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, vi } from "vitest";
import { WikiEditor } from "../src/web/components/editor/wiki-editor.js";
import { translate } from "./translate.js";

const ui = {
  Label: "label",
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Button: ({ variant: _variant, size: _size, ...props }: ButtonProps) => <button {...props} />,
  Separator: ({ orientation, className }: SeparatorProps) => (
    <span aria-hidden="true" data-orientation={orientation} className={className} />
  ),
  Textarea: ({ className, ...props }: TextareaProps) => (
    <span className={className}>
      <textarea {...props} />
    </span>
  ),
};

/** Provide a fresh editor host and restore simulated browser geometry after each test. */
export function setupEditorView() {
  let locale: "en-US" | "ru-RU";
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    const geometry = ["getClientRects", "getBoundingClientRect"].map((key) => ({
      key,
      original: Object.getOwnPropertyDescriptor(Range.prototype, key),
    }));
    const rect = new DOMRect(8, 8, 10, 18);
    // JSDOM does not calculate the line geometry Tiptap uses for positioning.
    Object.defineProperty(Range.prototype, "getClientRects", {
      configurable: true,
      value: () => [rect],
    });
    Object.defineProperty(Range.prototype, "getBoundingClientRect", {
      configurable: true,
      value: () => rect,
    });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("ClipboardEvent", Event);
    vi.stubGlobal("scrollBy", vi.fn());
    locale = "en-US";
    vi.stubGlobal("__KANEO_PLUGIN_HOST__", {
      ui,
      useT: () => translate(locale),
    });
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    return async () => {
      try {
        await act(async () => root.unmount());
      } finally {
        host.remove();
        for (const { key, original } of geometry) {
          if (original) Object.defineProperty(Range.prototype, key, original);
          else Reflect.deleteProperty(Range.prototype, key);
        }
        vi.unstubAllGlobals();
      }
    };
  });

  return {
    /** Require both labeled mode tabs before switching editor views. */
    tabs() {
      const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
      const t = translate(locale);
      const visual = tabs.find((tab) => tab.getAttribute("aria-label") === t("editorVisual"));
      const source = tabs.find((tab) => tab.getAttribute("aria-label") === t("editorSource"));
      if (!visual || !source) throw new Error("Missing visual or Markdown editor tab");
      return { visual, source };
    },
    get host() {
      return host;
    },
    get root() {
      return root;
    },
    get locale() {
      return locale;
    },
    set locale(value: "en-US" | "ru-RU") {
      locale = value;
    },
  };
}

export function Draft({ original, onChange }: { original: string; onChange: (markdown: string) => void }) {
  const [value, setValue] = useState(original);
  return (
    <WikiEditor
      editable
      value={value}
      onChange={(markdown) => {
        onChange(markdown);
        setValue(markdown);
      }}
    />
  );
}
