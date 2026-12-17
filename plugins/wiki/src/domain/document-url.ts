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

// Resolve only the canonical Wiki reader route; never infer a project from a page ID.
export function documentTarget(
	value: string,
	workspaceId: string,
	origins: string[] = [],
) {
	if (!isDocumentUrl(value)) return null;
	try {
		const relative = value.startsWith("/");
		const url = new URL(value, "https://wiki.invalid");
		if (
			!relative &&
			!origins.some((origin) => new URL(origin).origin === url.origin)
		)
			return null;
		if (
			url.pathname !==
				`/dashboard/workspace/${encodeURIComponent(workspaceId)}/plugin/wiki/docs` ||
			url.search
		)
			return null;
		const params = new URLSearchParams(url.hash.slice(1));
		if (
			params.getAll("project").length !== 1 ||
			params.getAll("page").length !== 1
		)
			return null;
		const projectId = params.get("project"),
			pageId = params.get("page");
		if (
			![projectId, pageId].every(
				(id) =>
					id &&
					id.length <= 256 &&
					!Array.from(id).some(
						(char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127,
					),
			)
		)
			return null;
		return { projectId: projectId as string, pageId: pageId as string };
	} catch {
		return null;
	}
}
