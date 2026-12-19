import { Toolbar } from "@base-ui/react/toolbar";
import { Tooltip } from "@base-ui/react/tooltip";
import { Button, Separator } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import type { Editor } from "@tiptap/core";
import { CellSelection } from "@tiptap/pm/tables";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import {
  AtSign,
  GripVertical,
  Link,
  type LucideIcon,
  Maximize,
  MessageSquarePlus,
  Minimize,
  Palette,
  Plus,
  Redo2,
  Search,
  Undo2,
} from "lucide-react";
import { Fragment, useCallback, useMemo, useState } from "react";
import { openComment } from "../review/highlights.js";
import { WikiSelect } from "../panel-controls.js";
import { BlockPicker, showBlocks } from "./block-picker.js";
import { openEntityPicker, WikiEntityTrigger } from "./entities/index.js";
import { FormatPanel, type PanelName } from "./format-panel.js";
import { usePageFullscreen } from "../../hooks/use-page-fullscreen.js";
import { languages } from "../../../shared/document/rich-extensions.js";
import { marks, formatActions, tableActions } from "./format-actions.js";
import { useToolbarFocus } from "../../hooks/use-toolbar-focus.js";

const showTableTools = ({
  editor,
  element,
  from,
  to,
}: {
  editor: Editor;
  element: HTMLElement;
  from: number;
  to: number;
}) =>
  !editor.isDestroyed &&
  editor.isEditable &&
  (editor.view.hasFocus() || element.contains(element.ownerDocument.activeElement)) &&
  (from === to || editor.state.selection instanceof CellSelection) &&
  editor.isActive("table");

function ToolButton({
  icon: Icon,
  label,
  active,
  destructive,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  destructive?: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={<Toolbar.Button render={<Button type="button" variant="ghost" size="xs" />} />}
        className="kaneo-tiptap-bubble-btn wiki-editor-tool"
        aria-label={label}
        aria-pressed={active}
        data-destructive={destructive || undefined}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClick}
      >
        <Icon size={16} aria-hidden="true" />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side="top" sideOffset={4} className="wiki-editor-tooltip-positioner">
          <Tooltip.Popup className="wiki-editor-tooltip">{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

export function WikiEditorToolbar({ editor, canReview }: { editor: Editor; canReview?: boolean }) {
  const t = useWikiT();
  const [panel, setPanel] = useState<PanelName>();
  const context = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      code: e.isActive("codeBlock"),
      language: e.getAttributes("codeBlock").language ?? "",
      link: e.isActive("link"),
      words: e.storage.characterCount.words(),
      characters: e.storage.characterCount.characters(),
    }),
  });
  function toggle(name: PanelName) {
    setPanel((current) => (current === name ? undefined : name));
  }
  const active = useEditorState({
    editor,
    selector: ({ editor }) => formatActions.map(({ mark, attrs }) => (mark ? editor.isActive(mark, attrs) : undefined)),
  });

  const [tableVisible, setTableVisible] = useState(false);
  const { toolbarRef, tableMenuRef, returnToEditor } = useToolbarFocus(editor, tableVisible, setPanel);
  const screen = usePageFullscreen(editor, toolbarRef);
  const menuParent = useCallback(
    () => editor.view.dom.closest<HTMLElement>(".wiki-editor") ?? editor.view.dom.ownerDocument.body,
    [editor],
  );
  const selectedCell = useCallback(() => {
    const { node } = editor.view.domAtPos(editor.state.selection.from);
    const element = node instanceof Element ? node : node.parentElement;
    return element?.closest<HTMLElement>("td, th") ?? null;
  }, [editor]);
  // Leave room for the sticky tools when the selection is near the top.
  const flipBelowToolbar = useCallback(
    () => ({
      boundary: [],
      crossAxis: false,
      padding: {
        top: (toolbarRef.current?.parentElement?.getBoundingClientRect().bottom ?? 0) + 8,
      },
    }),
    [toolbarRef],
  );
  const tableOptions = useMemo(
    () => ({
      placement: "top-start" as const,
      flip: flipBelowToolbar,
      shift: { boundary: menuParent(), padding: 2 },
      offset: 4,
      onShow: () => setTableVisible(true),
      onHide: () => setTableVisible(false),
    }),
    [menuParent, flipBelowToolbar],
  );

  return (
    <Tooltip.Provider>
      <div className="wiki-toolbar-wrap">
        <Toolbar.Root
          ref={toolbarRef}
          onKeyDownCapture={returnToEditor}
          className="wiki-editor-toolbar"
          aria-label={t("editorFormatting")}
        >
          <ToolButton label={t("editorInsertBlock")} icon={Plus} onClick={() => showBlocks(editor)} />
          <ToolButton
            label={t("editorCurrentBlockActions")}
            icon={GripVertical}
            onClick={() => showBlocks(editor, "block")}
          />
          <WikiEntityTrigger editor={editor} />
          <ToolButton
            label={t("editorStyleAndColor")}
            active={panel === "editorStyle"}
            icon={Palette}
            onClick={() => toggle("editorStyle")}
          />
          <ToolButton label={t("editorLink")} active={context.link} icon={Link} onClick={() => toggle("editorLink")} />
          <ToolButton
            label={t("editorFindAndReplace")}
            active={panel === "editorFind"}
            icon={Search}
            onClick={() => toggle("editorFind")}
          />
          <ToolButton label={t("editorUndo")} icon={Undo2} onClick={() => editor.chain().focus().undo().run()} />
          <ToolButton label={t("editorRedo")} icon={Redo2} onClick={() => editor.chain().focus().redo().run()} />
          {formatActions.map((action, index) => (
            <Fragment key={action.title}>
              {(index === marks.length || index === 0) && (
                <Separator orientation="vertical" className="kaneo-tiptap-bubble-separator" />
              )}
              <ToolButton
                icon={action.icon}
                label={t(action.title)}
                active={active[index]}
                onClick={() => action.run(editor)}
              />
            </Fragment>
          ))}
          {screen && (
            <div className="wiki-fullscreen-toggle">
              <ToolButton
                icon={screen.expanded ? Minimize : Maximize}
                label={t(screen.expanded ? "editorExitFullScreen" : "editorEnterFullScreen")}
                onClick={screen.toggle}
              />
            </div>
          )}
        </Toolbar.Root>
        {context.code && (
          <div className="wiki-tool-panel">
            <WikiSelect
              compact
              hideLabel
              label={t("editorCodeLanguage")}
              value={context.language}
              onChange={(value) =>
                editor
                  .chain()
                  .focus()
                  .updateAttributes("codeBlock", {
                    language: value || null,
                  })
                  .run()
              }
              options={[
                { value: "", label: t("editorPlainText") },
                ...languages.map((value) => ({ value, label: value })),
              ]}
            />
          </div>
        )}
        {panel && <FormatPanel key={panel} editor={editor} panel={setPanel} name={panel} />}
      </div>
      <BlockPicker editor={editor} panel={setPanel} />
      <BubbleMenu
        editor={editor}
        appendTo={menuParent}
        pluginKey="wiki-selection-bubble"
        shouldShow={({ editor: e, state }) =>
          !e.isDestroyed &&
          e.isEditable &&
          e.isFocused &&
          !state.selection.empty &&
          !(state.selection instanceof CellSelection) &&
          !!state.doc.textBetween(state.selection.from, state.selection.to)
        }
        className="kaneo-tiptap-bubble wiki-table-bubble"
        options={{
          placement: "top",
          shift: { padding: 8 },
          flip: flipBelowToolbar,
          offset: 6,
        }}
      >
        <Toolbar.Root
          aria-label={t("editorSelectionFormatting")}
          className="wiki-editor-table-tools"
          onKeyDownCapture={returnToEditor}
        >
          {marks.map((action, i) => (
            <ToolButton
              key={action.title}
              icon={action.icon}
              label={t(action.title)}
              active={active[i]}
              onClick={() => action.run(editor)}
            />
          ))}
          {canReview && (
            <ToolButton
              label={t("editorCommentOnSelection")}
              icon={MessageSquarePlus}
              onClick={() => openComment(editor)}
            />
          )}
          <ToolButton
            label={t("editorEditLink")}
            icon={Link}
            active={context.link}
            onClick={() => toggle("editorLink")}
          />
          <ToolButton
            label={t("editorLinkToKaneo")}
            icon={AtSign}
            onClick={() => openEntityPicker(editor, undefined, "link")}
          />
          <ToolButton label={t("editorTextStyle")} icon={Palette} onClick={() => toggle("editorStyle")} />
        </Toolbar.Root>
      </BubbleMenu>
      <BubbleMenu
        ref={tableMenuRef}
        appendTo={menuParent}
        getReferencedVirtualElement={selectedCell}
        editor={editor}
        pluginKey="wiki-table-bubble"
        className="kaneo-tiptap-bubble wiki-table-bubble"
        shouldShow={showTableTools}
        options={tableOptions}
      >
        {tableVisible && (
          <Toolbar.Root
            aria-label={t("editorTableLabel")}
            className="wiki-editor-table-tools"
            onKeyDownCapture={returnToEditor}
          >
            {tableActions.map((action) => (
              <Fragment key={action.command}>
                <ToolButton
                  icon={action.icon}
                  label={t(action.command)}
                  destructive={"destructive" in action}
                  onClick={() => editor.chain().focus()[action.command]().run()}
                />
                {"separator" in action && (
                  <Separator orientation="vertical" className="kaneo-tiptap-bubble-separator" />
                )}
              </Fragment>
            ))}
          </Toolbar.Root>
        )}
      </BubbleMenu>
      <div className="wiki-statistics">
        {t("editorWords", { count: context.words })} · {t("editorCharacters", { count: context.characters })}
      </div>
    </Tooltip.Provider>
  );
}
