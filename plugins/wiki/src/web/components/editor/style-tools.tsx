import { Button } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Pilcrow,
  RemoveFormatting,
  Subscript,
  Superscript,
  X,
} from "lucide-react";
import { WikiSelect } from "../panel-controls.js";
import { Toggle } from "./format-toggle.js";

const tones = ["#dc2626", "#d97706", "#16a34a", "#0d9488", "#2563eb", "#7c3aed", "#db2777"];

export function StyleTools({ editor: e, onRuby }: { editor: Editor; onRuby: () => void }) {
  const t = useWikiT();
  useEditorState({
    editor: e,
    selector: ({ transactionNumber }) => transactionNumber,
  });
  const style = e.getAttributes("textStyle");
  const chain = () => e.chain().focus();
  return (
    <>
      {(
        [
          ["left", "editorAlignLeft", AlignLeft],
          ["center", "editorAlignCenter", AlignCenter],
          ["right", "editorAlignRight", AlignRight],
          ["justify", "editorAlignJustify", AlignJustify],
        ] as const
      ).map(([value, label, Icon]) => (
        <Toggle
          key={value}
          label={t(label)}
          active={e.isActive({ textAlign: value })}
          run={() => chain().setTextAlign(value).run()}
        >
          <Icon size={15} />
        </Toggle>
      ))}
      <WikiSelect
        compact
        hideLabel
        label={t("editorFont")}
        value={style.fontFamily ?? ""}
        onChange={(value) => (value ? chain().setFontFamily(value).run() : chain().unsetFontFamily().run())}
        options={[
          { value: "", label: t("editorDefaultFont") },
          { value: "sans-serif", label: t("editorSansSerif") },
          { value: "serif", label: t("editorSerif") },
          { value: "monospace", label: t("editorMonospace") },
          { value: "Georgia", label: "Georgia" },
          { value: "Verdana", label: "Verdana" },
        ]}
      />
      <WikiSelect
        compact
        hideLabel
        label={t("editorFontSize")}
        value={style.fontSize ?? ""}
        onChange={(value) => (value ? chain().setFontSize(value).run() : chain().unsetFontSize().run())}
        options={[
          { value: "", label: t("editorSize") },
          ...[10, 12, 14, 16, 18, 20, 24, 30, 36, 48, 64].map((size) => ({
            value: `${size}px`,
            label: `${size}px`,
          })),
        ]}
      />
      <WikiSelect
        compact
        hideLabel
        label={t("editorLineHeight")}
        value={style.lineHeight ?? ""}
        onChange={(value) => (value ? chain().setLineHeight(value).run() : chain().unsetLineHeight().run())}
        options={[
          { value: "", label: t("editorSpacing") },
          ...[1, 1.25, 1.5, 1.75, 2, 2.5].map((height) => ({
            value: String(height),
            label: height.toLocaleString(t("locale")),
          })),
        ]}
      />
      <Toggle label={t("editorSubscript")} active={e.isActive("subscript")} run={() => chain().toggleSubscript().run()}>
        <Subscript size={15} />
      </Toggle>
      <Toggle
        label={t("editorSuperscript")}
        active={e.isActive("superscript")}
        run={() => chain().toggleSuperscript().run()}
      >
        <Superscript size={15} />
      </Toggle>
      <Button type="button" size="xs" variant="ghost" onClick={onRuby}>
        {t("editorRubyText")}
      </Button>
      <Toggle
        label={t("editorShowInvisible")}
        active={e.storage.invisibleCharacters.visibility()}
        run={() => chain().toggleInvisibleCharacters().run()}
      >
        <Pilcrow size={15} />
      </Toggle>
      <Toggle
        label={t("editorClearFormatting")}
        run={() => chain().unsetAllMarks().clearNodes().unsetTextAlign().run()}
      >
        <RemoveFormatting size={15} />
      </Toggle>
      {(["editorText", "editorHighlight", "editorBackground"] as const).map((kind) => (
        <div key={kind} className="wiki-colors">
          {t(kind)}
          {[null, ...tones].map((tone) => {
            const color = tone && (kind === "editorText" ? tone : `${tone}40`);
            const label = t("editorColor", {
              kind: t(kind),
              color: color ?? t("editorDefaultColor"),
            });
            return (
              <button
                key={tone ?? "default"}
                type="button"
                aria-label={label}
                title={label}
                style={{ backgroundColor: color ?? "transparent" }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (kind === "editorText") {
                    if (color) chain().setColor(color).run();
                    else chain().unsetColor().run();
                  } else if (kind === "editorHighlight") {
                    if (color) chain().setHighlight({ color }).run();
                    else chain().unsetHighlight().run();
                  } else {
                    if (color) chain().setBackgroundColor(color).run();
                    else chain().unsetBackgroundColor().run();
                  }
                }}
              >
                {!color && <X size={12} />}
              </button>
            );
          })}
        </div>
      ))}
    </>
  );
}
