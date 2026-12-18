import { Button, Input } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import type { Editor } from "@tiptap/core";
import { FindAndReplacePluginKey } from "@tiptap/extension-find-and-replace";
import { NodeSelection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import { ArrowDown, ArrowUp, CaseSensitive, Regex, WholeWord, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { localEmoji } from "../../../shared/document/rich-extensions.js";
import { isSafeWikiHref } from "../../../shared/document/wiki-href.js";
import { Toggle } from "./format-toggle.js";
import { StyleTools } from "./style-tools.js";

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

function FindTools({ editor }: Tools) {
  const t = useWikiT();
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
  const t = useWikiT();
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
  const t = useWikiT();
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
  const t = useWikiT();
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
        <StyleTools editor={editor} onRuby={() => panel("editorRubyText")} />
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
