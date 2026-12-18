import { Node } from "@tiptap/core";
import Audio from "@tiptap/extension-audio";
import Twitch from "@tiptap/extension-twitch";
import Youtube from "@tiptap/extension-youtube";
import type { DOMOutputSpec, Node as ProseMirrorNode } from "@tiptap/pm/model";

// Keep clipboard, drag previews and headless rendering inert. Only the
// viewer may resolve signed files or approve a remote request.
const inertMedia = {
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      src: { default: null },
      width: { default: null },
      title: { default: null },
    };
  },
  renderHTML({ node }: { node: ProseMirrorNode }): DOMOutputSpec {
    return ["div", { "data-media": node.type.name }, String(node.attrs.title || node.attrs.src || "")];
  },
};

const timedMedia = {
  ...inertMedia,
  addAttributes() {
    return { ...inertMedia.addAttributes(), captions: { default: null } };
  },
};
const Video = Node.create({
  name: "video",
  group: "block",
  ...timedMedia,
});

export function createMediaExtensions() {
  return [
    Audio.extend(timedMedia).configure({ addPasteHandler: false }),
    Youtube.extend(inertMedia).configure({
      addPasteHandler: false,
      nocookie: true,
    }),
    Twitch.extend(inertMedia).configure({
      addPasteHandler: false,
      autoplay: false,
    }),
    Video,
  ];
}
