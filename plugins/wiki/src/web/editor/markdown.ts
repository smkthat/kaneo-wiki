import { createBaseExtensions, KaneoImage } from "@local/kaneo-editor";
import { Marked } from "marked";
import { editorTranslations } from "./translations.js";

const sourceLexer = new Marked({ breaks: true, gfm: true });

export function isSafeWikiHref(href: unknown): href is string {
	if (typeof href !== "string" || !href || /[\p{Cc}\\]/u.test(href))
		return false;

	try {
		const url = new URL(href, "https://wiki.invalid/");
		return (
			(url.protocol === "http:" ||
				url.protocol === "https:" ||
				url.protocol === "mailto:") &&
			!url.username &&
			!url.password
		);
	} catch {
		return false;
	}
}

export function requiresMarkdownSource(source: string): boolean {
	try {
		const tokens = sourceLexer.lexer(source);
		// The visual editor cannot preserve separate link definitions.
		let sourceOnly = Object.keys(tokens.links).length > 0;
		sourceLexer.walkTokens(tokens, (token) => {
			if (
				token.type === "html" ||
				((token.type === "link" || token.type === "image") &&
					!isSafeWikiHref(token.href))
			) {
				sourceOnly = true;
			}
		});
		return sourceOnly;
	} catch {
		return true;
	}
}

const assetDownloadRoute =
	/^\/api\/plugins\/wiki\/projects\/([^/?#]+)\/pages\/([^/?#]+)\/assets\/([^/?#]+)\/download$/;

export function wikiAssetPath(href: string): string | null {
	const match = assetDownloadRoute.exec(href);
	if (!match) return null;

	try {
		const segments = match
			.slice(1)
			.map((segment) => decodeURIComponent(segment));
		return segments.every(
			(segment) =>
				segment !== "." && segment !== ".." && !/[\p{Cc}/\\?#]/u.test(segment),
		)
			? href
			: null;
	} catch {
		return null;
	}
}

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
		nodes: { image: WikiImage },
		tableResizable: false,
	}).map((extension) =>
		extension.name === "starterKit"
			? extension.configure({
					link: { openOnClick: false, isAllowedUri: isSafeWikiHref },
					heading: { levels: [1, 2, 3, 4, 5, 6] },
				})
			: extension.name === "markdown"
				? extension.configure({ marked: new Marked() })
				: extension,
	);
}
