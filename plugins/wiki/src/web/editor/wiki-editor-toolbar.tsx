import { Toolbar } from "@base-ui/react/toolbar";
import { Tooltip } from "@base-ui/react/tooltip";
import { Button, Separator } from "@kaneo/plugin-sdk/ui";
import { useT } from "@kaneo/plugin-sdk/web";
import type { Editor } from "@tiptap/core";
import { CellSelection } from "@tiptap/pm/tables";
import { useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import {
  AtSign,
  BetweenHorizontalEnd,
  BetweenHorizontalStart,
  BetweenVerticalEnd,
  BetweenVerticalStart,
  Bold,
  Braces,
  Code,
  Columns3,
  Grid2x2X,
  GripVertical,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  Highlighter,
  Italic,
  Link,
  List,
  ListOrdered,
  ListTodo,
  type LucideIcon,
  Maximize,
  Merge,
  MessageSquarePlus,
  Minimize,
  Palette,
  PanelLeft,
  PanelTop,
  Plus,
  Quote,
  Redo2,
  Rows3,
  Search,
  Split,
  Square,
  Strikethrough,
  Table2,
  Underline,
  Undo2,
} from "lucide-react";
import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { openComment } from "../review/highlights.js";
import { WikiSelect } from "../wiki-panel-controls.js";
import { BlockPicker, showBlocks } from "./block-picker.js";
import { openEntityPicker, WikiEntityTrigger } from "./entities/index.js";
import { FormatPanel, type PanelName } from "./format-panel.js";
import { usePageFullscreen } from "./page-fullscreen.js";
import { languages } from "./rich-extensions.js";
import type { EditorTranslationKey } from "./translations.js";

type FormatAction = {
  title: EditorTranslationKey;
  icon: LucideIcon;
  mark?: string;
  attrs?: { level: number };
  run: (editor: Editor) => boolean;
};

const blocks: FormatAction[] = [
  ...(
    [
      { level: 2, title: "editorHeadingTwo", icon: Heading2 },
      { level: 3, title: "editorHeadingThree", icon: Heading3 },
      { level: 4, title: "editorHeadingFour", icon: Heading4 },
      { level: 5, title: "editorHeadingFive", icon: Heading5 },
      { level: 6, title: "editorHeadingSix", icon: Heading6 },
    ] as const
  ).map(({ level, title, icon }) => ({
    title,
    icon,
    mark: "heading",
    attrs: { level },
    run: (editor: Editor) => editor.chain().focus().toggleHeading({ level }).run(),
  })),
  {
    title: "editorBulletList",
    icon: List,
    mark: "bulletList",
    run: (editor) => editor.chain().focus().toggleBulletList().run(),
  },
  {
    title: "editorTaskList",
    icon: ListTodo,
    mark: "taskList",
    run: (editor) => editor.chain().focus().toggleTaskList().run(),
  },
  {
    title: "editorOrderedList",
    icon: ListOrdered,
    mark: "orderedList",
    run: (editor) => editor.chain().focus().toggleOrderedList().run(),
  },
  {
    title: "editorQuote",
    icon: Quote,
    mark: "blockquote",
    run: (editor) => editor.chain().focus().toggleBlockquote().run(),
  },
  {
    title: "editorCodeBlock",
    icon: Braces,
    mark: "codeBlock",
    run: (editor) => editor.chain().focus().toggleCodeBlock().run(),
  },
  {
    title: "editorInsertTable",
    icon: Table2,
    run: (editor) => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
  },
];

const marks: FormatAction[] = [
  {
    title: "editorBold",
    icon: Bold,
    mark: "bold",
    run: (editor) => editor.chain().focus().toggleBold().run(),
  },
  {
    title: "editorItalic",
    icon: Italic,
    mark: "italic",
    run: (editor) => editor.chain().focus().toggleItalic().run(),
  },
  {
    title: "editorCode",
    icon: Code,
    mark: "code",
    run: (editor) => editor.chain().focus().toggleCode().run(),
  },
  {
    title: "editorUnderline",
    icon: Underline,
    mark: "underline",
    run: (e) => e.chain().focus().toggleUnderline().run(),
  },
  {
    title: "editorStrike",
    icon: Strikethrough,
    mark: "strike",
    run: (e) => e.chain().focus().toggleStrike().run(),
  },
  {
    title: "editorHighlight",
    icon: Highlighter,
    mark: "highlight",
    run: (e) => e.chain().focus().toggleHighlight({ color: "#facc1555" }).run(),
  },
];

const tableActions = [
  { command: "addColumnBefore", icon: BetweenVerticalStart },
  { command: "addColumnAfter", icon: BetweenVerticalEnd },
  {
    command: "deleteColumn",
    icon: Columns3,
    destructive: true,
    separator: true,
  },
  { command: "addRowBefore", icon: BetweenHorizontalStart },
  { command: "addRowAfter", icon: BetweenHorizontalEnd },
  { command: "deleteRow", icon: Rows3, destructive: true, separator: true },
  { command: "toggleHeaderRow", icon: PanelTop },
  { command: "toggleHeaderColumn", icon: PanelLeft },
  { command: "toggleHeaderCell", icon: Square },
  { command: "mergeCells", icon: Merge },
  { command: "splitCell", icon: Split, separator: true },
  { command: "deleteTable", icon: Grid2x2X, destructive: true },
] as const;

const formatActions = [...marks, ...blocks];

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
  const t = useT();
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

  const toolbarRef = useRef<HTMLDivElement>(null);
  const screen = usePageFullscreen(editor, toolbarRef);
  const tableMenuRef = useRef<HTMLDivElement>(null);
  const [tableVisible, setTableVisible] = useState(false);
  const focusTableOnShow = useRef(false);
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
    [],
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
  useLayoutEffect(() => {
    if (!tableVisible) return;
    editor.commands.setMeta("wiki-table-bubble", "updatePosition");
    if (!focusTableOnShow.current) return;
    const frame = requestAnimationFrame(() => {
      focusTableOnShow.current = false;
      tableMenuRef.current?.querySelector("button")?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, tableVisible]);

  useEffect(() => {
    const surface = editor.view.dom;
    function focusTools(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && !event.isComposing) {
        const key = event.key.toLowerCase();
        if (key === "f" || key === "k") {
          event.preventDefault();
          setPanel(key === "f" ? "editorFind" : "editorLink");
          return;
        }
        if (event.shiftKey && (key === "arrowup" || key === "arrowdown") && event.altKey) {
          event.preventDefault();
          showBlocks(editor, "block");
          return;
        }
      }
      if (!event.altKey || event.key !== "F10") return;
      event.preventDefault();
      const inTable =
        editor.isActive("table") && (editor.state.selection.empty || editor.state.selection instanceof CellSelection);
      if (inTable && !tableMenuRef.current?.querySelector("button")?.isConnected) {
        focusTableOnShow.current = true;
        editor.commands.setMeta("wiki-table-bubble", "show");
        return;
      }
      const tools = inTable ? tableMenuRef.current : toolbarRef.current;
      requestAnimationFrame(() => {
        if (!tools?.isConnected) return;
        (tools.querySelector<HTMLButtonElement>('button[tabindex="0"]') ?? tools.querySelector("button"))?.focus();
      });
    }
    surface.addEventListener("keydown", focusTools, true);
    const editMath = (event: Event) =>
      setPanel((event as CustomEvent<string>).detail === "inlineMath" ? "editorInlineMath" : "editorMathBlock");
    surface.addEventListener("wiki-math", editMath);
    return () => {
      surface.removeEventListener("wiki-math", editMath);
      surface.removeEventListener("keydown", focusTools, true);
    };
  }, [editor]);

  function returnToEditor(event: ReactKeyboardEvent) {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    // Base UI tooltips consume Escape while the event bubbles through the button.
    event.preventDefault();
    event.stopPropagation();
    editor.view.focus();
  }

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
