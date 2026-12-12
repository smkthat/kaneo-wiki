import {
	createBaseExtensions,
	EmbedBlock,
	KaneoImage,
} from "@local/kaneo-editor";
import { Editor, type Extension, type Mark } from "@tiptap/core";
import { Marked } from "marked";
import { inspectWikiSource } from "./markdown-codec.js";
import { editorTranslations } from "./translations.js";
import { isSafeWikiHref } from "./wiki-href.js";

export { parseWikiMarkdown, serializeWikiMarkdown } from "./markdown-codec.js";
export { isSafeWikiHref, wikiAssetPath } from "./wiki-href.js";

let inspector: Editor | undefined;

export function requiresMarkdownSource(source: string): boolean {
	try {
		inspector ??= new Editor({
			element: null,
			extensions: createWikiExtensions(),
			content: { type: "doc", content: [{ type: "paragraph" }] },
		});
		inspectWikiSource(inspector, source);
		return false;
	} catch {
		return true;
	}
}

// Never instantiate the upstream iframe until a viewer opts into external media.
const WikiEmbed = EmbedBlock.extend({
	renderHTML({ node }) {
		const url = node.attrs.url;
		return isSafeWikiHref(url)
			? [
					"div",
					{},
					[
						"a",
						{ href: url, rel: "noopener noreferrer", target: "_blank" },
						url,
					],
				]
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

export function createWikiExtensions(
	placeholder = editorTranslations["en-US"].editorPlaceholder,
) {
	return createBaseExtensions({
		placeholder,
		nodes: { image: WikiImage, embedBlock: WikiEmbed },
		tableResizable: false,
	}).map((extension) =>
		extension.name === "starterKit"
			? (extension as Extension)
					.extend({
						addExtensions() {
							// Markdown allows code inside links and other marks. StarterKit excludes them all by default.
							return (this.parent?.() ?? []).map((item) =>
								item.name === "code"
									? (item as Mark).extend({ excludes: "code" })
									: item,
							);
						},
					})
					.configure({
						link: { openOnClick: false, isAllowedUri: isSafeWikiHref },
						heading: { levels: [1, 2, 3, 4, 5, 6] },
					})
			: extension.name === "markdown"
				? extension.configure({ marked: new Marked() })
				: extension,
	);
}
