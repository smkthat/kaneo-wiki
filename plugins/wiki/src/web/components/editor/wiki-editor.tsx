import { refreshNodeLabels } from "./node-labels.js";
import { editSource } from "../../../domain/edit-source.js";
import { joinWikiSource, splitWikiSource } from "../../../domain/source-body.js";
import { readTags } from "../../../domain/tags.js";
import { Tabs } from "@base-ui/react/tabs";
import { Textarea } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import type { Editor } from "@tiptap/core";
import { TableOfContents } from "@tiptap/extension-table-of-contents";
import { NodeSelection } from "@tiptap/pm/state";
import type { DecorationSet } from "@tiptap/pm/view";
import { EditorContent, useEditor } from "@tiptap/react";
import { Info } from "lucide-react";
import { createPortal } from "react-dom";
import { EditorModeTabs } from "./editor-modes.js";
import { SourceDownload } from "./source-download.js";
import { type MouseEvent, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { collaborativeExtensions } from "../../lib/live/extensions.js";
import type { LiveSession } from "../../lib/live/session.js";
import type { WikiScope } from "../../lib/wiki-data.js";
import { editingExtensions } from "./editing-extensions.js";
import { createEntityEditorExtensions, WikiEntityPicker } from "./entities/index.js";
import {
  createWikiExtensions,
  parseWikiMarkdown,
  requiresMarkdownSource,
  serializeWikiMarkdown,
  wikiAssetPath,
} from "../../../shared/document/markdown.js";
import { MediaProvider, MediaTools, mediaViews } from "./media/index.js";
import { TaskItemWithCheckbox } from "./task-item.js";
import { copySelection, pasteSelection } from "./wiki-clipboard.js";
import { WikiEditorToolbar } from "./wiki-editor-toolbar.js";
import "./wiki-editor.css";
import "katex/dist/katex.min.css";
import "./writing.css";

function validLabelSource(value: string) {
  try {
    readTags(value);
    return true;
  } catch {
    return false;
  }
}

type WikiEditorProps = {
  value: string;
  onChange?: (value: string) => void;
  onAssetClick?: (path: string) => void;
  editable: boolean;
  scope?: WikiScope;
  pageId?: string;
  revision?: number;
  decorations?: DecorationSet;
  session?: LiveSession;
  onEditor?: (editor: Editor | null) => void;
  initialSource?: boolean;
  disabled?: boolean;
  modeTarget?: HTMLElement | null;
};

function VisualEditor({
  value,
  onChange,
  onAssetClick,
  editable,
  decorations,
  session,
  onEditor,
  scope,
  pageId,
  revision,
}: WikiEditorProps) {
  const toolsHintId = useId();
  const emitted = useRef(value);
  const t = useWikiT();
  const locale = t("locale");
  const localName = t("liveYou");
  const labels = useRef({ t, locale });
  const extensions = useMemo(
    () =>
      mediaViews([
        ...createWikiExtensions(undefined, {
          taskItem: TaskItemWithCheckbox,
          translate: (key) => labels.current.t(key),
          renderToggleButton: ({ element, isOpen }) => {
            element.setAttribute(
              "aria-label",
              labels.current.t(isOpen ? "editorCollapseDetails" : "editorExpandDetails"),
            );
          },
          entities: createEntityEditorExtensions((key) => labels.current.t(key)),
          interactive: editable,
          collaborative: !!session,
        }),
        ...(session ? collaborativeExtensions(session, localName) : []),
        ...(editable ? editingExtensions : decorations ? [] : [TableOfContents]),
      ]),
    [localName, editable, decorations, session],
  );
  const editor = useEditor({
    extensions,
    onBeforeCreate: ({ editor }) => {
      const doc = parseWikiMarkdown(editor, value);
      if (!session) editor.options.content = doc.toJSON();
    },
    editable,
    immediatelyRender: false,
    editorProps: {
      handleClickOn(view, _pos, node, nodePos, _event, direct) {
        if (!view.editable || !direct || !["inlineMath", "blockMath"].includes(node.type.name)) return false;
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)));
        view.dom.dispatchEvent(new CustomEvent("wiki-math", { detail: node.type.name }));
        return true;
      },
      decorations: () => decorations ?? null,
      transformPastedHTML: () => "",
      attributes: {
        class: "wiki-editor-content",
        role: editable ? "textbox" : "document",
        ...(editable
          ? {
              "aria-multiline": "true",
              "aria-describedby": toolsHintId,
              "aria-keyshortcuts": "Alt+F10",
            }
          : {}),
        "aria-label": t("editorContent"),
      },
      handleDOMEvents: {
        copy: copySelection,
        cut: copySelection,
        paste: pasteSelection,
        drop(view, event) {
          if (!view.editable || view.dragging || event.dataTransfer?.files?.length) return false;
          event.preventDefault();
          return true;
        },
      },
    },
    onUpdate: ({ editor }) => {
      if (session || !editor.isEditable) return;
      const markdown = serializeWikiMarkdown(editor);
      if (markdown === emitted.current) return;
      emitted.current = markdown;
      onChange?.(markdown);
    },
  });

  useLayoutEffect(() => {
    // Tiptap retains its extension callbacks. Refresh their DOM without
    // replacing the editor, its undo history or the collaborative document.
    const changed = labels.current.locale !== locale;
    labels.current = { t, locale };
    if (changed && editor && !editor.isDestroyed) refreshNodeLabels(editor, t);
  }, [editor, locale, t]);

  useEffect(() => {
    editor?.setEditable(editable, false);
  }, [editor, editable]);

  useEffect(() => {
    if (session || !editor || value === emitted.current) return;
    editor.commands.setContent(parseWikiMarkdown(editor, value), {
      emitUpdate: false,
    });
    emitted.current = value;
  }, [editor, value, session]);
  useEffect(() => {
    onEditor?.(editor);
    return () => onEditor?.(null);
  }, [editor, onEditor]);

  function openAsset(event: MouseEvent<HTMLDivElement>) {
    if (!onAssetClick || !(event.target instanceof Element)) return;
    const href = event.target.closest("a[href]")?.getAttribute("href");
    const path = href && wikiAssetPath(href);
    if (!path) return;
    event.preventDefault();
    onAssetClick(path);
  }

  return (
    <MediaProvider scope={scope} pageId={pageId} revision={revision}>
      {editable && (
        <span className="sr-only" id={toolsHintId}>
          {t("editorToolbarShortcut")}
        </span>
      )}
      {editable && editor && (
        <>
          <WikiEditorToolbar editor={editor} canReview={!!session} />
          <WikiEntityPicker editor={editor} />
          <MediaTools editor={editor} />
        </>
      )}
      <EditorContent className="kaneo-tiptap-content wiki-editor-prose" editor={editor} onClickCapture={openAsset} />
    </MediaProvider>
  );
}

export function WikiEditor(props: WikiEditorProps) {
  const { value, onChange, editable } = props;
  const t = useWikiT();
  const split = useMemo(() => splitWikiSource(value), [value]);
  const visual = {
    ...props,
    editable: editable && !props.disabled,
    value: split.body,
    onChange: (body: string) => onChange?.(joinWikiSource(split.prefix, body)),
  };
  const sourceOnly = useMemo(
    () =>
      !props.session && (split.kind === "ambiguous" || requiresMarkdownSource(split.body) || !validLabelSource(value)),
    [value, split, props.session],
  );
  const [showSource, setShowSource] = useState(sourceOnly || props.initialSource);
  const descriptionId = useId();
  const source = showSource || sourceOnly;
  const notice = sourceOnly && (
    <p className="wiki-editor-notice" id={descriptionId}>
      <Info size={14} aria-hidden="true" />
      {t("editorSourceOnly")}
      <SourceDownload source={value} revision={props.revision} />
    </p>
  );

  if (props.session)
    return (
      <div className="wiki-editor wiki-editor-editable">
        <VisualEditor {...visual} />
      </div>
    );
  if (!editable) {
    return (
      <div className="wiki-editor">
        {notice}
        {sourceOnly ? <pre className="wiki-editor-source-readonly">{value}</pre> : <VisualEditor {...visual} />}
      </div>
    );
  }

  return (
    <Tabs.Root
      className="wiki-editor wiki-editor-editable"
      value={source ? "source" : "visual"}
      onValueChange={(mode) => setShowSource(mode === "source")}
    >
      {props.modeTarget === undefined ? (
        <EditorModeTabs disabled={props.disabled} sourceOnly={sourceOnly} />
      ) : props.modeTarget ? (
        createPortal(<EditorModeTabs disabled={props.disabled} sourceOnly={sourceOnly} />, props.modeTarget)
      ) : null}
      {notice}
      <Tabs.Panel value="visual" className="wiki-editor-panel">
        {!source && <VisualEditor {...visual} />}
      </Tabs.Panel>
      <Tabs.Panel value="source" className="wiki-editor-panel">
        <Textarea
          disabled={props.disabled}
          aria-label={t("editorSource")}
          aria-describedby={sourceOnly ? descriptionId : undefined}
          className="wiki-editor-source"
          spellCheck={false}
          onChange={(event) => {
            setShowSource(true);
            onChange?.(editSource(value, event.target.value, event.target.selectionStart));
          }}
          value={value.replace(/\r\n?/g, "\n")}
        />
      </Tabs.Panel>
    </Tabs.Root>
  );
}
