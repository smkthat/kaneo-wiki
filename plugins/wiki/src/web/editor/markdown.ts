import type { TranslateFunction } from "@kaneo/plugin-sdk/web";
import { createBaseExtensions, EmbedBlock, KaneoImage, type KaneoTaskItem } from "@local/kaneo-editor";
import { Editor, type Extension, type Mark } from "@tiptap/core";
import UniqueID from "@tiptap/extension-unique-id";
import type { Node } from "@tiptap/pm/model";
import { Marked } from "marked";
import { createEntitySchema } from "./entities/schema.js";
import { inspectWikiSource } from "./markdown-codec.js";
import { createMediaExtensions } from "./media/schema.js";
import { richExtensions } from "./rich-extensions.js";
import { editorTranslations } from "./translations.js";
import { isSafeWikiHref } from "./wiki-href.js";

export { parseWikiMarkdown, serializeWikiMarkdown } from "./markdown-codec.js";
export { isSafeWikiHref, wikiAssetPath } from "./wiki-href.js";

let inspector: Editor | undefined;

export function inspectWikiBody(source: string) {
  try {
    inspector ??= new Editor({
      element: null,
      extensions: createWikiExtensions(),
      content: { type: "doc", content: [{ type: "paragraph" }] },
    });
    return inspectWikiSource(inspector, source);
  } catch {
    return null;
  }
}

export function requiresMarkdownSource(source: string): boolean {
  return !inspectWikiBody(source);
}

// Never instantiate the upstream iframe until a viewer opts into external media.
const WikiEmbed = EmbedBlock.extend({
  renderHTML({ node }) {
    const url = node.attrs.url;
    return isSafeWikiHref(url)
      ? ["div", {}, ["a", { href: url, rel: "noopener noreferrer", target: "_blank" }, url]]
      : ["div", {}];
  },
});

// Keep Kaneo image nodes but defer external requests until the reader opens the link.
const WikiImage = KaneoImage.extend({
  renderHTML({ HTMLAttributes }) {
    const { src, alt, title } = HTMLAttributes;
    const label = typeof alt === "string" ? alt : "";
    if (!isSafeWikiHref(src)) return ["span", {}, label];

    return [
      "a",
      {
        href: src,
        title,
        class: "wiki-editor-image-link",
        target: "_blank",
        rel: "noopener noreferrer",
        contenteditable: "false",
      },
      label || src,
    ];
  },
});

export function checkboxLabel(t: TranslateFunction, node: Node) {
  const title = node.firstChild?.textContent;
  return title ? t("editorTaskCheckboxTitle", { title }) : t("editorTaskCheckbox");
}

// Tiptap retains these controls across locale changes. Keep the DOM so expanded
// sections, loaded media and marked changes survive an interface language change.
export function refreshNodeLabels(editor: Editor, t: TranslateFunction) {
  editor.state.doc.descendants((node, pos) => {
    const kind = node.type.name;
    if (kind !== "taskItem" && kind !== "details" && kind !== "wikiCallout") return;
    const dom = editor.view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement)) return;
    if (kind === "taskItem") {
      dom.querySelector('[role="checkbox"]')?.setAttribute("aria-label", checkboxLabel(t, node));
    } else if (kind === "details") {
      dom
        .querySelector(":scope > button")
        ?.setAttribute(
          "aria-label",
          t(dom.classList.contains("is-open") ? "editorCollapseDetails" : "editorExpandDetails"),
        );
    } else {
      dom.setAttribute("aria-label", t("editorNote"));
    }
  });
}

export function createWikiExtensions(
  placeholder = editorTranslations["en-US"].editorPlaceholder,
  {
    entities,
    taskItem,
    translate,
    interactive = false,
    collaborative = false,
  }: {
    entities?: ReturnType<typeof createBaseExtensions>;
    taskItem?: typeof KaneoTaskItem;
    translate?: TranslateFunction;
    interactive?: boolean;
    collaborative?: boolean;
  } = {},
) {
  return createBaseExtensions({
    placeholder,
    nodes: {
      image: WikiImage,
      embedBlock: WikiEmbed,
      taskItem,
    },
    extra: [
      ...richExtensions(translate),
      ...createMediaExtensions(),
      ...(entities ?? createEntitySchema()),
      UniqueID.extend({
        onCreate() {
          // Opening a visual preview must not backfill IDs or alter the saved source.
          // Keep the extension's normal transaction handling for newly edited blocks.
        },
      }).configure({
        types: ["wikiEntityCard", "wikiCallout"],
        attributeName: "blockId",
        updateDocument: interactive && !collaborative,
      }),
    ],
    tableResizable: interactive,
  }).map((extension) =>
    extension.name === "starterKit"
      ? (extension as Extension)
          .extend({
            addExtensions() {
              // Markdown allows code inside links and other marks. StarterKit excludes them all by default.
              return (this.parent?.() ?? []).map((item) =>
                item.name === "code" ? (item as Mark).extend({ excludes: "code" }) : item,
              );
            },
          })
          .configure({
            codeBlock: false,
            ...(collaborative ? { undoRedo: false } : {}),
            link: { openOnClick: false, isAllowedUri: isSafeWikiHref },
            heading: { levels: [1, 2, 3, 4, 5, 6] },
          })
      : extension.name === "markdown"
        ? extension.configure({ marked: new Marked() })
        : extension.name === "placeholder" && translate
          ? extension.configure({
              placeholder: () => translate("editorPlaceholder"),
            })
          : extension,
  );
}
