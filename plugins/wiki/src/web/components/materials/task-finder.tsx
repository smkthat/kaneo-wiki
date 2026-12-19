import { useWikiT } from "../../hooks/use-wiki-t.js";
import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { Node } from "@tiptap/pm/model";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { taskOccurrences, type TaskOccurrence } from "../../../domain/task-occurrences.js";
import { WikiButton } from "../primitives.js";
import { revealDetails } from "../editor/reveal-details.js";

type FinderState = {
  matches: TaskOccurrence[];
  index: number;
  decorations: DecorationSet;
};
const key = new PluginKey<FinderState>("wikiTaskFinder");

function find(doc: Node, taskId: string, index: number, previous?: TaskOccurrence[]): FinderState {
  const matches = previous ?? taskOccurrences(doc).filter((hit) => hit.taskId === taskId);
  index = matches.length ? ((index % matches.length) + matches.length) % matches.length : 0;
  const hit = matches[index];
  const attrs = { class: "wiki-task-match" };
  const decorations = hit
    ? [hit.atom ? Decoration.node(hit.from, hit.to, attrs) : Decoration.inline(hit.from, hit.to, attrs)]
    : [];
  return {
    matches,
    index,
    decorations: DecorationSet.create(doc, decorations),
  };
}

export function TaskFinder({
  editor,
  taskId,
  check,
  onClose,
}: {
  editor: Editor;
  taskId: string;
  check: () => Promise<boolean>;
  onClose: (reason?: "empty") => void;
}) {
  const t = useWikiT(),
    revealPending = useRef(false),
    closeButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const plugin = new Plugin<FinderState>({
      key,
      state: {
        init: () => find(editor.state.doc, taskId, 0),
        apply(tr, prev) {
          const delta: number = tr.getMeta(key) ?? 0;
          if (!tr.docChanged && !delta) return prev;
          return find(tr.doc, taskId, prev.index + delta, tr.docChanged ? undefined : prev.matches);
        },
      },
      props: { decorations: (state) => key.getState(state)?.decorations },
    });
    revealPending.current = true;
    editor.registerPlugin(plugin);
    return () => {
      if (!editor.isDestroyed) editor.unregisterPlugin(key);
    };
  }, [editor, taskId]);
  const subscribe = useCallback(
    (notify: () => void) => {
      editor.on("transaction", notify);
      return () => {
        editor.off("transaction", notify);
      };
    },
    [editor],
  );
  const current = useSyncExternalStore(subscribe, () => key.getState(editor.state));
  const total = current?.matches.length ?? 0;
  useEffect(() => {
    if (!current) return;
    if (!total) {
      onClose("empty");
      return;
    }
    if (!revealPending.current) return;
    revealPending.current = false;
    const pane = editor.view.dom;
    const match = pane.querySelector<HTMLElement>(".wiki-task-match");
    if (!match) return;
    const focused = document.activeElement;
    const expanded = revealDetails(match, pane);
    match.scrollIntoView?.({ block: "center" });
    if (expanded) {
      // Tiptap's toggle focuses the editor on the next frame.
      const frame = requestAnimationFrame(() => {
        if (document.activeElement !== pane) return;
        const button =
          focused instanceof HTMLElement && focused.closest(".wiki-task-finder") ? focused : closeButton.current;
        button?.focus({ preventScroll: true });
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [current, total, editor, onClose]);
  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (
        event.target instanceof Element &&
        event.target.closest(".wiki-label-editor, .wiki-label-search")?.querySelector(".wiki-label-options")
      )
        return;
      const popups = document.querySelectorAll<HTMLElement>(
        'dialog[open], [role="dialog"], [role="menu"], [role="listbox"]',
      );
      if (
        [...popups].some(
          (popup) => !popup.closest("[hidden], [inert], [aria-hidden=true]") && (popup.checkVisibility?.() ?? true),
        )
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    // Escape closes the finder before the surrounding reader exits full screen.
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [onClose]);
  useEffect(() => {
    closeButton.current?.focus({ preventScroll: true });
  }, []);
  async function step(delta: number) {
    if (!(await check())) {
      onClose();
      return;
    }
    if (editor.isDestroyed || !key.getState(editor.state)) return;
    revealPending.current = true;
    editor.view.dispatch(editor.state.tr.setMeta(key, delta).setMeta("addToHistory", false));
  }
  return (
    <div className="wiki-task-finder">
      <span role="status">
        {t("taskMatchPosition", {
          current: total ? (current?.index ?? 0) + 1 : 0,
          total,
        })}
      </span>
      {total > 1 && (
        <>
          <WikiButton type="button" size="icon-xs" aria-label={t("taskMatchPrevious")} onClick={() => void step(-1)}>
            <ChevronLeft />
          </WikiButton>
          <WikiButton type="button" size="icon-xs" aria-label={t("taskMatchNext")} onClick={() => void step(1)}>
            <ChevronRight />
          </WikiButton>
        </>
      )}
      <WikiButton type="button" ref={closeButton} size="icon-xs" aria-label={t("close")} onClick={() => onClose()}>
        <X />
      </WikiButton>
    </div>
  );
}
