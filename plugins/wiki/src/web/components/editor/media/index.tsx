import type { AnyExtension, Node } from "@tiptap/core";
import FileHandler from "@tiptap/extension-file-handler";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { insertFiles } from "./tools.js";
import { MediaView } from "./views.js";
import "./media.css";

export { MediaTools, openMediaPicker } from "./tools.js";
export { MediaProvider } from "./views.js";

const types = new Set(["image", "embedBlock", "video", "audio", "youtube", "twitch"]);

export function mediaViews(extensions: AnyExtension[]): AnyExtension[] {
  return [
    ...extensions.map((extension) =>
      types.has(extension.name)
        ? (extension as Node).extend({
            addNodeView() {
              return ReactNodeViewRenderer(MediaView);
            },
          })
        : extension,
    ),
    FileHandler.configure({
      consumePasteEvent: true,
      onPaste: (editor, files) => insertFiles(editor, files, editor.state.selection.from),
      onDrop: insertFiles,
    }),
  ];
}
