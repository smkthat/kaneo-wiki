import { type Editor, Extension } from "@tiptap/core";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { Plugin } from "@tiptap/pm/state";
import type { LiveSession } from "./session.js";

// The Yjs binding stores formatting on XmlText, never on an inline XmlElement.
// Keep real marks on surrounding text. Don't present local-only marks on atoms.
const TextMarks = Extension.create({
  name: "wikiTextMarks",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction(transactions, _, state) {
          if (!transactions.some((tr) => tr.docChanged)) return;
          const tr = state.tr;
          state.doc.descendants((node, pos) => {
            if (node.isInline && !node.isText && node.marks.length) tr.removeMark(pos, pos + node.nodeSize);
          });
          return tr.docChanged ? tr : undefined;
        },
      }),
    ];
  },
});

export function setCollaboratorNames(
  editor: Editor | null,
  session: LiveSession,
  names: Map<string, string>,
  fallback: string,
) {
  session.setNames(names, fallback);
  if (!editor || editor.isDestroyed) return;
  // y-tiptap reuses the same cursor DOM while its client ID stays the same.
  const states = session.awareness.getStates();
  for (const cursor of editor.view.dom.querySelectorAll<HTMLElement>("[data-wiki-caret]")) {
    const label = cursor.querySelector(".collaboration-carets__label");
    const user = states.get(Number(cursor.dataset.wikiCaret))?.user;
    if (label && user) label.textContent = user.name;
  }
}

export function collaborativeExtensions(session: LiveSession, localName: string) {
  return [
    Collaboration.configure({ document: session.doc, field: "default" }),
    CollaborationCaret.configure({
      provider: session,
      render(user) {
        const cursor = CollaborationCaret.options.render(user);
        cursor.dataset.wikiCaret = String(user.clientId);
        return cursor;
      },
      user: { name: localName, color: "#2563eb" },
    }),
    TextMarks,
  ];
}
