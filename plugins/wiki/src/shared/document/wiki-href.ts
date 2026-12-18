export function isSafeWikiHref(href: unknown): href is string {
  if (typeof href !== "string" || !href.trim() || /[\p{Cc}\\]/u.test(href)) return false;

  try {
    const url = new URL(href, "https://wiki.invalid/");
    return (
      (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:") &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

const assetDownloadRoute = /^\/api\/plugins\/wiki\/projects\/([^/?#]+)\/pages\/([^/?#]+)\/assets\/([^/?#]+)\/download$/;

export function wikiAssetPath(href: string): string | null {
  const match = assetDownloadRoute.exec(href);
  if (!match) return null;

  try {
    const segments = match.slice(1).map((segment) => decodeURIComponent(segment));
    return segments.every((segment) => segment !== "." && segment !== ".." && !/[\p{Cc}/\\?#]/u.test(segment))
      ? href
      : null;
  } catch {
    return null;
  }
}
