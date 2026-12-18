import { getEmbedUrlFromTwitchUrl } from "@tiptap/extension-twitch";
import { getEmbedUrlFromYoutubeUrl } from "@tiptap/extension-youtube";
import { pagePath } from "../../../../contracts.js";
import type { WikiScope } from "../../../lib/wiki-data.js";
import { isSafeWikiHref, wikiAssetPath } from "../../../../shared/document/wiki-href.js";

export type MediaScope = {
  scope?: WikiScope;
  pageId?: string;
  revision?: number;
};

export function downloadPath(url: string, { scope, pageId, revision }: MediaScope) {
  if (!scope || !pageId || !wikiAssetPath(url)) return null;
  const path = `${pagePath(scope.projectId, pageId)}/assets/`;
  const prefix = `/api/plugins/wiki${path}`;
  if (!url.startsWith(prefix)) return null;
  const suffix = url.slice(prefix.length);
  if (!/^[a-zA-Z0-9_-]+\/download$/.test(suffix)) return null;
  return path + suffix + (revision === undefined ? "" : `?revision=${revision}`);
}

export function webURL(value: unknown) {
  if (!isSafeWikiHref(value) || !/^https?:\/\//i.test(value)) return null;
  return new URL(value);
}

export function remoteSource(type: string, url: URL) {
  const youtube = getEmbedUrlFromYoutubeUrl({
    url: url.href,
    nocookie: true,
    controls: true,
  });
  if (type === "youtube" || (type === "embedBlock" && youtube)) {
    if (!youtube) return null;
    const player = new URL(youtube);
    if (!/^\/embed\/[\w-]+$/.test(player.pathname)) return null;
    const result = new URL(player.pathname, "https://www.youtube-nocookie.com");
    const start = url.searchParams.get("start") ?? url.searchParams.get("t");
    if (start && /^\d+s?$/.test(start)) result.searchParams.set("start", start.replace(/s$/, ""));
    const playlist = url.searchParams.get("list");
    if (playlist && /^[\w-]+$/.test(playlist)) result.searchParams.set("list", playlist);
    return result;
  }
  const twitch = getEmbedUrlFromTwitchUrl({
    url: url.href,
    parent: window.location.hostname,
  });
  if (type === "twitch" || (type === "embedBlock" && twitch)) {
    if (!twitch) return null;
    const player = new URL(twitch);
    player.searchParams.set("autoplay", "false");
    return player;
  }
  return url;
}
