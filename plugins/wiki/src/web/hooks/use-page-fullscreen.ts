import type { Editor } from "@tiptap/core";
import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";

// Only the editor's sticky formatting bar covers the top of the scroll area.
function contentTop(page: HTMLElement, control: HTMLElement, editor: Editor) {
  return editor.isEditable && control.parentElement
    ? control.parentElement.getBoundingClientRect().bottom
    : page.getBoundingClientRect().top;
}

// Keep the document mounted in its original scroll container. Portals for menus,
// review and Kaneo task dialogs remain available outside the workspace.
export function usePageFullscreen(editor: Editor | null, control: RefObject<HTMLElement | null>) {
  const pageRef = useRef<HTMLElement | null>(null);
  const [available, setAvailable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const anchor = useRef<{ pos: number; top: number } | null>(null);
  const toggle = useCallback(() => {
    const page = pageRef.current;
    const trigger = control.current;
    if (!page || !trigger) return;
    // Track the visible line, which can be far from the caret after scrolling.
    if (page.scrollTop > 0 && editor && !editor.isDestroyed) {
      const view = editor.view;
      const rect = view.dom.getBoundingClientRect();
      const top = contentTop(page, trigger, editor);
      const line =
        top > rect.top && top < rect.bottom
          ? view.posAtCoords({ left: rect.left + rect.width / 2, top: top + 8 })
          : null;
      if (line)
        anchor.current = {
          pos: line.pos,
          top: view.coordsAtPos(line.pos).top - top,
        };
    }
    setExpanded((current) => !current);
  }, [editor, control]);

  useLayoutEffect(() => {
    pageRef.current = control.current?.closest<HTMLElement>(".wiki-main") ?? null;
    setAvailable(!!pageRef.current);
  }, [control]);

  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!page || !expanded) return;
    const doc = page.ownerDocument;
    const restore = isolateWikiSurface(page);
    page.dataset.fullscreen = "";
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing) return;
      // A modal owns Escape even while focus is moving into its portal.
      if (page?.closest('[inert], [aria-hidden="true"]')) return;
      // ProseMirror prevents the native Escape action even without an open menu.
      // Nested pickers stop propagation or consume Escape on their own controls.
      if (event.defaultPrevented && (!editor || editor.isDestroyed || event.target !== editor.view.dom)) return;
      if (event.target !== doc.body && event.target instanceof Node && !page?.contains(event.target)) return;
      toggle();
    }
    doc.addEventListener("keydown", onKeyDown);
    return () => {
      doc.removeEventListener("keydown", onKeyDown);
      delete page.dataset.fullscreen;
      restore();
    };
  }, [expanded, editor, toggle, control]);

  const wasExpanded = useRef(false);
  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!page || wasExpanded.current === expanded) return;
    wasExpanded.current = expanded;
    const line = anchor.current;
    anchor.current = null;
    const trigger = control.current;
    if (!editor || editor.isDestroyed) return;
    if (trigger && line && line.pos <= editor.state.doc.content.size) {
      page.scrollTop += editor.view.coordsAtPos(line.pos).top - contentTop(page, trigger, editor) - line.top;
    }
    if (!editor.isEditable) return;
    editor
      .chain()
      .setMeta("wiki-selection-bubble", "updatePosition")
      .setMeta("wiki-table-bubble", "updatePosition")
      .run();
  }, [expanded, editor, control]);

  return available ? { expanded, toggle } : null;
}

export function isolateWikiSurface(page: HTMLElement) {
  const doc = page.ownerDocument;
  const hidden: HTMLElement[] = [];
  // Exclude covered navigation from the tab order without touching body portals.
  for (let branch = page; branch.parentElement && branch.parentElement !== doc.body; branch = branch.parentElement) {
    for (const sibling of branch.parentElement.children) {
      if (sibling instanceof HTMLElement && sibling !== branch && !sibling.inert) {
        sibling.inert = true;
        hidden.push(sibling);
      }
    }
  }
  return () => {
    for (const element of hidden) element.inert = false;
  };
}
