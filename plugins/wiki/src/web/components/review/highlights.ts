import type { Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { DecorationSet } from "@tiptap/pm/view";
import { useEffect, useRef } from "react";
import { anchorHighlights, commentAt } from "./anchors.js";

const key = new PluginKey<DecorationSet>("wiki-discussions");
const add = "wiki-comment";

export function openComment(editor: Editor) {
  editor.view.dom.dispatchEvent(new CustomEvent(add));
}
export function useHighlights(
  editor: Editor | null | undefined,
  threads: Parameters<typeof anchorHighlights>[1],
  revision: number,
  onOpen: (id?: string) => void,
  defer: boolean,
) {
  const current = useRef(onOpen);
  current.current = onOpen;
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const root = editor.view.dom;
    const open = () => current.current();
    const plugin = new Plugin<DecorationSet>({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, old) {
          return tr.getMeta(key) ?? old.map(tr.mapping, tr.doc);
        },
      },
      props: {
        decorations: (state) => key.getState(state),
        handleKeyDown(_view, event) {
          if ((event.ctrlKey || event.metaKey) && event.altKey && event.key.toLowerCase() === "m") {
            event.preventDefault();
            open();
            return true;
          }
          return false;
        },
        handleClick(view, pos, event) {
          const target = event.target;
          if (!(target instanceof Element) || target.closest("a,button,input") || !target.closest("[data-wiki-thread]"))
            return false;
          const highlights = key.getState(view.state);
          const ids = highlights && commentAt(highlights, pos);
          const id = ids?.[0] ?? target.closest<HTMLElement>("[data-wiki-thread]")?.dataset.wikiThread;
          if (id && view.state.selection.empty) {
            current.current(id);
            return true;
          }
          return false;
        },
      },
    });
    editor.registerPlugin(plugin);
    root.addEventListener(add, open);
    return () => {
      root.removeEventListener(add, open);
      editor.unregisterPlugin(key);
    };
  }, [editor]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    // Keep the plugin's transaction-mapped ranges until offsets match the editor.
    if (defer || threads.some((thread) => thread.mappedAnchor && thread.mappedAnchor.revision !== revision)) return;
    const { doc, tr } = editor.state;
    const next = anchorHighlights(doc, threads, revision);
    editor.view.dispatch(tr.setMeta(key, next).setMeta("addToHistory", false));
  }, [editor, threads, revision, defer]);
}
