import FindAndReplace from "@tiptap/extension-find-and-replace";
import InvisibleCharacters from "@tiptap/extension-invisible-characters";
import NodeRange from "@tiptap/extension-node-range";
import Typography from "@tiptap/extension-typography";
import { CharacterCount, Focus, Selection } from "@tiptap/extensions";

export const editingExtensions = [
  Focus.configure({ mode: "shallowest", className: "wiki-focused-block" }),
  Selection,
  CharacterCount,
  Typography,
  NodeRange.configure({ key: "Mod" }),
  InvisibleCharacters.configure({ visible: false }),
  FindAndReplace.configure({ searchDebounceMs: 0, injectCSS: false }),
];
