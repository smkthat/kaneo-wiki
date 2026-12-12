import { Extension } from "@tiptap/core";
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
						if (node.isInline && !node.isText && node.marks.length)
							tr.removeMark(pos, pos + node.nodeSize);
					});
					return tr.docChanged ? tr : undefined;
				},
			}),
		];
	},
});

export function collaborativeExtensions(session: LiveSession) {
	return [
		Collaboration.configure({ document: session.doc, field: "default" }),
		CollaborationCaret.configure({
			provider: session,
			user: { name: "You", color: "#2563eb" },
		}),
		TextMarks,
	];
}
