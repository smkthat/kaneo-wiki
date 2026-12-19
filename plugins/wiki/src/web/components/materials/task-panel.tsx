import { type TaskPanelProps, useCurrentUser, usePluginApi } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useInfiniteQuery } from "@tanstack/react-query";
import type { PageSummary } from "../../../contracts.js";
import { LoadState, WikiButton, WikiIcon } from "../primitives.js";
import { wikiHref } from "../../lib/navigation.js";
import { projectTaskPagesPath } from "../../fetchers/tasks.js";
import { useProjectAccess } from "../../hooks/queries/use-project-access.js";
import { wikiFreshness, wikiKey } from "../../lib/wiki-data.js";

type Cursor = { title: string; id: string };
type Batch = {
  items: (PageSummary & { count: number; manual: boolean })[];
  next: Cursor | null;
};

export function WikiTaskPanel({ workspaceId, projectId, taskId }: TaskPanelProps) {
  const t = useWikiT();
  const user = useCurrentUser();
  const api = usePluginApi();
  const scope = { userId: user?.id ?? "", workspaceId, projectId };
  const access = useProjectAccess(scope);
  const allowed = !!access.data && access.isFetchedAfterMount;
  const linked = useInfiniteQuery({
    ...wikiFreshness,
    queryKey: [...wikiKey(scope), "task-pages", taskId],
    enabled: allowed,
    staleTime: 0,
    retry: false,
    refetchInterval: 30000,
    initialPageParam: null as Cursor | null,
    getNextPageParam: (batch: Batch) => batch.next ?? undefined,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({
        expectedWorkspaceId: workspaceId,
        limit: "16",
      });
      if (pageParam) {
        q.set("afterId", pageParam.id);
        q.set("afterTitle", pageParam.title);
      }
      return api.get<Batch>(projectTaskPagesPath(projectId, taskId, true) + "?" + q);
    },
  });

  if (!allowed)
    return (
      <LoadState error={access.isError || access.data === null} retry={() => void access.refetch()} skeleton="list" />
    );

  if (linked.isError || linked.isPending || !linked.isFetchedAfterMount)
    return (
      <div className="wiki-task-panel">
        <LoadState error={linked.isError} retry={() => void linked.refetch()} skeleton="list" />
      </div>
    );

  const items = new Map(linked.data.pages.flatMap((batch) => batch.items.map((page) => [page.id, page] as const)));

  return (
    <div className="wiki-task-panel">
      {items.size ? (
        <ul className="wiki-linked-pages">
          {[...items.values()].map((page) => (
            <li key={page.id}>
              <a className="wiki-linked-page" href={wikiHref(workspaceId, projectId, page.id)} title={page.title}>
                <WikiIcon name="file" />
                <span>{page.title}</span>
                <WikiIcon className="wiki-linked-page-arrow" name="arrowUpRight" />
              </a>
              {page.count > 0 && (
                <a
                  className="wiki-related-page-count"
                  aria-label={t("findRelatedTaskCount", {
                    title: page.title,
                    count: page.count,
                  })}
                  title={t("findRelatedTask", { title: page.title })}
                  href={wikiHref(workspaceId, projectId, page.id) + "&task=" + encodeURIComponent(taskId)}
                >
                  {page.count}
                </a>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="wiki-linked-pages-empty">{t("linkedPagesEmpty")}</p>
      )}
      {linked.hasNextPage && (
        <WikiButton type="button" disabled={linked.isFetching} onClick={() => void linked.fetchNextPage()}>
          {t("moreRelatedPages")}
        </WikiButton>
      )}
    </div>
  );
}
