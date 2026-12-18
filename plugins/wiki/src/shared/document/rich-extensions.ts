import { isChangeOrigin } from "@tiptap/extension-collaboration";
import { Plugin } from "@tiptap/pm/state";
import { Node } from "@tiptap/core";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
import { Emoji, emojis } from "@tiptap/extension-emoji";
import Highlight from "@tiptap/extension-highlight";
import Mathematics from "@tiptap/extension-mathematics";
import RubyText from "@tiptap/extension-ruby-text";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyleKit } from "@tiptap/extension-text-style";
import { common, createLowlight } from "lowlight";
import { type EditorTranslationKey, editorTranslations } from "./translations.js";

const lowlight = createLowlight(common);
export const languages = lowlight.listLanguages().sort();
export const localEmoji = emojis.filter((item) => item.emoji).map(({ fallbackImage: _, ...item }) => item);

export function richExtensions(
  t: (key: EditorTranslationKey) => string = (key) => editorTranslations["en-US"][key],
  renderToggleButton?: (props: {
    element: { setAttribute(name: string, value: string): void };
    isOpen: boolean;
  }) => void,
) {
  const Callout = Node.create({
    name: "wikiCallout",
    group: "block",
    content: "block+",
    defining: true,
    parseHTML: () => [{ tag: "aside[data-wiki-callout]" }],
    renderHTML: () => ["aside", { "data-wiki-callout": "", "aria-label": t("editorNote") }, 0],
  });

  return [
    CodeBlockLowlight.configure({
      lowlight,
      HTMLAttributes: { class: "kaneo-tiptap-codeblock hljs" },
    }),
    TextStyleKit,
    TextAlign.configure({ types: ["heading", "paragraph"] }),
    Highlight.configure({ multicolor: true }),
    Subscript,
    Superscript,
    RubyText,
    Details.configure({
      persist: false,
      ...(renderToggleButton && { renderToggleButton }),
    }),
    DetailsContent,
    DetailsSummary,
    Mathematics.configure({
      katexOptions: {
        throwOnError: false,
        trust: false,
        maxSize: 20,
        maxExpand: 500,
      },
    }),
    Emoji.extend({
      addProseMirrorPlugins() {
        return (this.parent?.() ?? []).map((plugin) => {
          const append = plugin.spec.appendTransaction;
          if (!append) return plugin;
          return new Plugin({
            ...plugin.spec,
            appendTransaction(transactions, before, after) {
              if (transactions.some(isChangeOrigin)) return;
              return append.call(plugin, transactions, before, after);
            },
          });
        });
      },
      // Native glyphs only. No fallback image requests or canvas fingerprinting.
      addStorage() {
        return { emojis: this.options.emojis, isSupported: () => true };
      },
    }).configure({ emojis: localEmoji, enableEmoticons: true }),
    Callout,
  ];
}
