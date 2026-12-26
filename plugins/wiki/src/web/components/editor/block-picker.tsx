/** Position and navigate block actions near the editor selection. */
import { autoUpdate, computePosition, flip, offset, shift, size } from "@floating-ui/dom";
import { Button } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import type { Editor } from "@tiptap/core";
import { DragHandle } from "@tiptap/extension-drag-handle-react";
import { NodeSelection, Selection } from "@tiptap/pm/state";
import { useEditorState } from "@tiptap/react";
import { GripVertical, Plus } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { actOnBlock, insertionQuery } from "./block-commands.js";
import { editorTranslations } from "../../../shared/document/translations.js";
import { type BlockPickerProps, type Choice, type Menu, choices, showBlocks } from "./block-choices.js";

export { showBlocks } from "./block-choices.js";

function caretRect(editor: Editor) {
  const { left, top, bottom } = editor.view.coordsAtPos(editor.state.selection.from);
  return new DOMRect(left, top, 1, bottom - top);
}

/** Apply only commands present in the filtered menu, whether clicked or selected with Enter. */
export function BlockPicker(props: BlockPickerProps) {
  const { editor } = props;
  const t = useWikiT();
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const hover = useRef(-1);
  const [manual, setManual] = useState<Menu>();
  const [dismissed, dismiss] = useState<number>();
  const [index, select] = useState(0);
  const query = useEditorState({
    editor,
    selector: ({ editor }) => insertionQuery(editor.state),
  });
  const open = manual !== undefined || (query !== null && query.from !== dismissed);
  const filter = query?.query.trim().toLowerCase() ?? "";
  const items = open
    ? choices(props, manual ?? "insert")
        .map((item) => ({ ...item, title: t(item.key) }))
        .filter(
          ({ key, title }) =>
            title.toLowerCase().includes(filter) || editorTranslations["en-US"][key].toLowerCase().includes(filter),
        )
    : [];
  const current = Math.min(index, items.length - 1);
  const active = items[current];
  function close() {
    setManual(undefined);
    dismiss(query?.from);
    select(0);
  }
  function choose(item: Choice) {
    close();
    if (query) editor.commands.deleteRange({ from: query.from, to: query.to });
    item.run();
  }
  useEffect(() => {
    const surface = editor.view.dom;
    function show(event: Event) {
      setManual((event as CustomEvent<Menu>).detail);
      dismiss(undefined);
      select(0);
    }
    surface.addEventListener("wiki-blocks", show);
    return () => surface.removeEventListener("wiki-blocks", show);
  }, [editor]);
  useEffect(() => {
    if (!query) dismiss(undefined);
    else setManual(undefined);
    select(0);
  }, [query]);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !open) return;
    const anchor = {
      getBoundingClientRect: () => caretRect(editor),
      contextElement: editor.view.dom,
    };
    const reposition = () =>
      void computePosition(anchor, el, {
        placement: "bottom-start",
        strategy: "fixed",
        middleware: [
          offset(5),
          flip(),
          shift({ padding: 8 }),
          size({
            padding: 8,
            apply({ availableHeight }) {
              el.style.maxHeight = `${Math.min(320, availableHeight)}px`;
            },
          }),
        ],
      }).then(({ x, y }) => {
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
      });
    return autoUpdate(anchor, el, reposition, {
      elementResize: typeof ResizeObserver !== "undefined",
    });
  }, [open, editor]);
  useEffect(() => {
    if (!open) return;
    const el = editor.view.dom;
    function outside(event: Event) {
      if (event.target instanceof Node && !list.current?.contains(event.target)) close();
    }
    /** Leave unmatched keys and composition events to the editor. */
    function key(event: KeyboardEvent) {
      if (event.isComposing) return;
      if (event.key === "Escape") close();
      else if (items.length && ["ArrowDown", "ArrowUp"].includes(event.key))
        select((current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
      else if (active && event.key === "Enter") choose(active);
      else {
        if (manual || event.key === "Tab") close();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    el.addEventListener("keydown", key, true);
    el.ownerDocument.addEventListener("pointerdown", outside, true);
    el.setAttribute("aria-controls", id);
    if (active) {
      const activeId = `${id}-${current}`;
      el.setAttribute("aria-activedescendant", activeId);
      el.ownerDocument.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
    }
    return () => {
      el.removeEventListener("keydown", key, true);
      el.ownerDocument.removeEventListener("pointerdown", outside, true);
      el.removeAttribute("aria-controls");
      el.removeAttribute("aria-activedescendant");
    };
  });
  return (
    <>
      <DragHandle
        editor={editor}
        className="wiki-block-handle"
        onNodeChange={({ pos }) => {
          hover.current = pos;
        }}
      >
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          title={t("editorInsertBelow")}
          aria-label={t("editorInsertBelow")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (actOnBlock(editor, hover.current, "below")) showBlocks(editor);
          }}
        >
          <Plus size={14} />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          title={t("editorDragOrOpen")}
          aria-label={t("editorBlockActions")}
          onClick={() => {
            const pos = hover.current;
            const { doc, tr } = editor.state;
            if (pos < 0 || pos >= doc.content.size) return;
            const node = doc.nodeAt(pos);
            editor.view.dispatch(
              tr.setSelection(node?.isAtom ? NodeSelection.create(doc, pos) : Selection.near(doc.resolve(pos))),
            );
            showBlocks(editor, "block");
          }}
        >
          <GripVertical size={15} />
        </Button>
      </DragHandle>
      {open &&
        createPortal(
          <div
            id={id}
            role="listbox"
            aria-label={t(manual === "block" ? "editorBlockActions" : "editorInsertBlock")}
            className="wiki-block-list"
            ref={list}
          >
            {!items.length && <span>{t("editorNoMatchingBlocks")}</span>}
            {items.map((item, i) => (
              <button
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={current === i}
                id={`${id}-${i}`}
                key={item.key}
                onMouseDown={(event) => event.preventDefault()}
                onPointerMove={() => select(i)}
                onClick={() => choose(item)}
              >
                <item.icon size={15} />
                {item.title}
              </button>
            ))}
          </div>,
          editor.view.dom.ownerDocument.body,
        )}
    </>
  );
}
