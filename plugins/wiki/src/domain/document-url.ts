export const MAX_DOCUMENT_LINKS = 100;
export function isDocumentUrl(value: string) {
	if (
		Array.from(value).some(
			(char) =>
				char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127 || char === "\\",
		)
	)
		return false;
	if (value.startsWith("/") && !value.startsWith("//")) return true;
	try {
		const url = new URL(value);
		return (
			["http:", "https:"].includes(url.protocol) &&
			!url.username &&
			!url.password
		);
	} catch {
		return false;
	}
}
export function readDocumentLink(input: { title: string; url: string }) {
	const title = input.title.trim(),
		url = input.url.trim();
	if (
		!title ||
		title.length > 300 ||
		url.length > 2048 ||
		!isDocumentUrl(url) ||
		Array.from(title).some(
			(char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
		)
	)
		return null;
	return { title, url };
}
