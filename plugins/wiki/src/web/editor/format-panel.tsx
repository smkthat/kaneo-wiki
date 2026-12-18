import { Button, Input } from "@kaneo/plugin-sdk/ui";
import { useT } from "@kaneo/plugin-sdk/web";
import type { Editor } from "@tiptap/core";
import { FindAndReplacePluginKey } from "@tiptap/extension-find-and-replace";
import { NodeSelection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  CaseSensitive,
  Pilcrow,
  Regex,
  RemoveFormatting,
  Subscript,
  Superscript,
  WholeWord,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { WikiSelect } from "../wiki-panel-controls.js";
import { localEmoji } from "./rich-extensions.js";
import { isSafeWikiHref } from "./wiki-href.js";

export type PanelName =
  | "editorLink"
  | "editorStyle"
  | "editorEmoji"
  | "editorFind"
  | "editorInlineMath"
  | "editorMathBlock"
  | "editorRubyText";
type Props = {
  editor: Editor;
  name: PanelName;
  panel: (name?: PanelName) => void;
};
type Tools = { editor: Editor; close: () => void };

function Toggle({
  className,
  active,
  label,
  run,
  children,
}: {
  className?: string;
  active?: boolean;
  label: string;
  run: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      className={className}
      size="icon-xs"
      type="button"
      aria-label={label}
      title={label}
      variant="ghost"
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
    >
      {children}
    </Button>
  );
}

const tones = ["#dc2626", "#d97706", "#16a34a", "#0d9488", "#2563eb", "#7c3aed", "#db2777"];
function StyleTools({ editor: e, panel }: Props) {
  const t = useT();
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
      <Button type="button" size="xs" variant="ghost" onClick={() => panel("editorRubyText")}>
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
                  if (kind === "editorText") color ? chain().setColor(color).run() : chain().unsetColor().run();
                  if (kind === "editorHighlight")
                    color ? chain().setHighlight({ color }).run() : chain().unsetHighlight().run();
                  if (kind === "editorBackground")
                    color ? chain().setBackgroundColor(color).run() : chain().unsetBackgroundColor().run();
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

function FindTools({ editor }: Tools) {
  const t = useT();
  const state = useEditorState({
    editor,
    selector: ({ editor }) => {
      const result = FindAndReplacePluginKey.getState(editor.state);
      if (!result) return null;
      const { currentIndex, results, wholeWord, caseSensitive, useRegex } = result;
      return {
        index: currentIndex === null ? 0 : currentIndex + 1,
        count: results.length,
        wholeWord,
        caseSensitive,
        useRegex,
      };
    },
  });
  useEffect(
    () => () => {
      if (!editor.isDestroyed) editor.chain().clearSearch().setReplaceTerm("").run();
    },
    [editor],
  );
  if (!state) return null;
  return (
    <>
      <Input
        type="search"
        aria-label={t("editorFindText")}
        placeholder={t("editorFind")}
        onChange={(event) => editor.commands.setSearchTerm(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          if (event.shiftKey) editor.commands.goToPreviousResult();
          else editor.commands.goToNextResult();
        }}
      />
      <output>
        {state.index} / {state.count}
      </output>
      <Toggle label={t("editorPreviousMatch")} run={() => editor.commands.goToPreviousResult()}>
        <ArrowUp size={15} />
      </Toggle>
      <Toggle label={t("editorNextMatch")} run={() => editor.commands.goToNextResult()}>
        <ArrowDown size={15} />
      </Toggle>
      <Toggle
        label={t("editorMatchCase")}
        active={state.caseSensitive}
        run={() => editor.commands.setCaseSensitive(!state.caseSensitive)}
      >
        <CaseSensitive size={16} />
      </Toggle>
      <Toggle
        label={t("editorWholeWords")}
        active={state.wholeWord}
        run={() => editor.commands.setWholeWord(!state.wholeWord)}
      >
        <WholeWord size={16} />
      </Toggle>
      <Toggle label={t("editorRegex")} active={state.useRegex} run={() => editor.commands.setUseRegex(!state.useRegex)}>
        <Regex size={15} />
      </Toggle>
      <Input
        aria-label={t("editorReplacement")}
        placeholder={t("editorReplaceWith")}
        onChange={(event) => editor.commands.setReplaceTerm(event.target.value)}
      />
      <Button
        size="xs"
        type="button"
        variant="outline"
        disabled={!state.count}
        onClick={() => editor.commands.replace()}
      >
        {t("editorReplace")}
      </Button>
      <Button
        size="xs"
        type="button"
        variant="outline"
        disabled={!state.count}
        onClick={() => editor.commands.replaceAll()}
      >
        {t("editorReplaceAll")}
      </Button>
    </>
  );
}

function EmojiTools({ editor, close }: Tools) {
  const t = useT();
  const [query, filter] = useState("");
  const items = localEmoji.filter(
    (item) =>
      item.name.includes(query.toLowerCase()) || item.shortcodes.some((code) => code.includes(query.toLowerCase())),
  );
  return (
    <>
      <Input
        type="search"
        aria-label={t("editorSearchEmoji")}
        placeholder={t("editorSearchEmoji")}
        onChange={(event) => filter(event.target.value)}
      />
      <div className="wiki-emoji">
        {!items.length && <span>{t("editorNoMatches")}</span>}
        {items.slice(0, 120).map((item) => (
          <button
            type="button"
            key={item.name}
            title={t("editorEmojiName", { name: item.name })}
            aria-label={t("editorEmojiName", { name: item.name })}
            onClick={() => {
              editor
                .chain()
                .focus()
                .setEmoji(item.shortcodes[0] ?? item.name)
                .run();
              close();
            }}
          >
            {item.emoji}
          </button>
        ))}
      </div>
    </>
  );
}

function EditField({ editor: e, name, close }: { name: PanelName } & Tools) {
  const t = useT();
  const link = name === "editorLink";
  const ruby = name === "editorRubyText";
  const inline = name === "editorInlineMath";
  const kind = link ? "link" : ruby ? "rubyText" : inline ? "inlineMath" : "blockMath";
  const key = link ? "href" : ruby ? "rt" : "latex";
  const [value, setValue] = useState<string>(e.getAttributes(kind)[key] ?? "");
  const { selection } = e.state;
  const editing = selection instanceof NodeSelection && selection.node.type.name === kind;
  const raw = value.trim();
  const valid = raw && (!link || isSafeWikiHref(raw)) && (!ruby || !selection.empty || e.isActive(kind));
  function apply() {
    if (!valid) return;
    const chain = e.chain().focus();
    if (link) {
      if (e.isActive("link") || !selection.empty) chain.extendMarkRange("link").setLink({ href: raw }).run();
      else
        chain
          .insertContent({
            type: "text",
            text: raw,
            marks: [{ type: "link", attrs: { href: raw } }],
          })
          .run();
    } else if (ruby) chain.extendMarkRange("rubyText").setRubyText({ rt: raw }).run();
    else if (editing) chain.updateAttributes(kind, { latex: raw }).run();
    else if (inline) chain.insertInlineMath({ latex: raw }).run();
    else chain.insertBlockMath({ latex: raw }).run();
    close();
  }
  return (
    <>
      <Input
        aria-label={t(name)}
        placeholder={link ? t("editorPasteUrl") : ruby ? t("editorReading") : t("editorLatex")}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            apply();
          }
        }}
      />
      {ruby && selection.empty && !e.isActive(kind) && <span>{t("editorSelectText")}</span>}
      {link && raw && !valid && <span role="alert">{t("editorInvalidUrl")}</span>}
      <Button size="xs" type="button" disabled={!valid} onClick={apply}>
        {t("editorApply")}
      </Button>
      {(link || ruby) && e.isActive(kind) && (
        <Button
          size="xs"
          type="button"
          variant="ghost"
          onClick={() => {
            e.chain().focus().extendMarkRange(kind).unsetMark(kind).run();
            close();
          }}
        >
          {t("editorRemove")}
        </Button>
      )}
    </>
  );
}

export function FormatPanel(props: Props) {
  const t = useT();
  const { name, editor, panel } = props;
  const row = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    row.current?.querySelector<HTMLInputElement>('input:not([aria-hidden="true"])')?.focus();
  }, []);
  function close() {
    panel();
    editor.commands.focus();
  }
  return (
    <fieldset
      ref={row}
      aria-label={t(name)}
      className="wiki-tool-panel"
      onKeyDown={(event) => {
        // Escape in a portaled select should dismiss just its listbox.
        if (event.target instanceof Node && !event.currentTarget.contains(event.target)) return;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
      }}
    >
      {name === "editorStyle" ? (
        <StyleTools {...props} />
      ) : name === "editorFind" ? (
        <FindTools editor={editor} close={close} />
      ) : name === "editorEmoji" ? (
        <EmojiTools editor={editor} close={close} />
      ) : (
        <EditField name={name} editor={editor} close={close} />
      )}
      <Toggle className="wiki-close-tools" label={t("editorCloseTools")} run={close}>
        <X size={15} />
      </Toggle>
    </fieldset>
  );
}
