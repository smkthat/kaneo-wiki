import { useKaneoApi } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useQuery } from "@tanstack/react-query";

import { useState } from "react";

import { type WikiPage } from "../../../contracts.js";

import { type WikiScope } from "../../lib/wiki-data.js";

function authorImageUrl(image: string | null | undefined) {
  if (!image?.trim()) return null;
  try {
    const url = new URL(image, window.location.href);
    if (
      url.origin === window.location.origin &&
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {
    // Invalid or unavailable profile images use the author's initials.
  }
  return null;
}

export function AuthorAvatar({ scope, authorId }: { scope: WikiScope; authorId: WikiPage["authorId"] }) {
  const t = useWikiT();
  const kaneoApi = useKaneoApi();
  const members = useQuery({
    queryKey: ["wiki", scope.userId, scope.workspaceId, "members"],
    queryFn: () =>
      kaneoApi.get<{ id: string; name: string; image: string | null }[]>(
        `/workspace/${encodeURIComponent(scope.workspaceId)}/members`,
      ),
    enabled: Boolean(authorId),
  });
  const author = members.data?.find((member) => member.id === authorId);
  const authorImage = authorImageUrl(author?.image);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const initials = author?.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join("")
    .toLocaleUpperCase(t("locale"));
  return (
    <span
      className="wiki-author-avatar"
      role="img"
      aria-label={author?.name}
      aria-hidden={!author || undefined}
      title={author?.name}
    >
      {authorImage && failedImage !== authorImage ? (
        <img src={authorImage} alt="" onError={() => setFailedImage(authorImage)} />
      ) : (
        initials || "?"
      )}
    </span>
  );
}
