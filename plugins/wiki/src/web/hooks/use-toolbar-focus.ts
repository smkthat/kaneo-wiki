import type { Editor } from "@tiptap/core";
import { CellSelection } from "@tiptap/pm/tables";
import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useLayoutEffect, useRef } from "react";
import { showBlocks } from "../components/editor/block-picker.js";
import type { PanelName } from "../components/editor/format-panel.js";

export function useToolbarFocus(editor: Editor, tableVisible: boolean, setPanel: (name: PanelName) => void) {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const tableMenuRef = useRef<HTMLDivElement>(null);
  const focusTableOnShow = useRef(false);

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
  }, [editor, setPanel]);

  function returnToEditor(event: ReactKeyboardEvent) {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    // Base UI tooltips consume Escape while the event bubbles through the button.
    event.preventDefault();
    event.stopPropagation();
    editor.view.focus();
  }
  return { toolbarRef, tableMenuRef, returnToEditor };
}
