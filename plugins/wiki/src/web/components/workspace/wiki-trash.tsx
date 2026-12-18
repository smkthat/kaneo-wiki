import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, RotateCcw, Trash2 } from "lucide-react";
import { useId } from "react";
import { type PageSummary, pagePath, projectPath, type WikiPage } from "../../../contracts.js";
import { LoadState } from "../primitives.js";
import { fetchPages } from "../../fetchers/pages.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { type WikiScope, wikiFreshness, wikiKey } from "../../lib/wiki-data.js";

export function WikiTrash({
  scope,
  pages,
  canWrite,
  onClose,
  onRestore,
}: {
  scope: WikiScope;
  pages: PageSummary[];
  canWrite: boolean;
  onClose: () => void;
  onRestore: (id: string) => void;
}) {
  const t = useWikiT();
  const api = useWorkspaceApi(scope);
  const client = useQueryClient();
  const headingId = useId();
  const date = new Intl.DateTimeFormat(t("locale"), { dateStyle: "medium" });
  const active = new Set(pages.map(({ id }) => id));
  const key = wikiKey(scope);
  const trash = useQuery({
    ...wikiFreshness,
    queryKey: [...key, "trash"],
    queryFn: () => fetchPages<PageSummary>((path) => api.get(path), `${projectPath(scope.projectId)}/trash`),
  });
  const restore = useMutation({
    mutationFn: ({ id, toRoot }: { id: string; toRoot: boolean }) =>
      api.post<WikiPage>(`${pagePath(scope.projectId, id)}/restore`, toRoot ? { parentId: null } : {}),
    onSuccess: async (page) => {
      client.setQueryData([...key, "page", page.id], page);
      await client.invalidateQueries({ queryKey: key });
      onRestore(page.id);
    },
  });
  return (
    <section aria-labelledby={headingId} className="wiki-work-panel wiki-work-panel--card">
      <div className="wiki-panel-heading-row">
        <h1 id={headingId}>{t("trash")}</h1>
        <Button onClick={onClose} size="sm" type="button" variant="outline">
          {t("close")}
        </Button>
      </div>
      {trash.isPending || trash.isError ? (
        <LoadState error={trash.isError} retry={() => void trash.refetch()} />
      ) : trash.data.length ? (
        <ul className="wiki-panel-list">
          {trash.data.map(({ id, title, parentId, deletedAt }) => {
            const toRoot = parentId !== null && !active.has(parentId);
            return (
              <li className="wiki-panel-row" key={id}>
                <div className="wiki-panel-row-main">
                  <FileText aria-hidden="true" size={16} />
                  <div>
                    <p className="wiki-panel-row-title">{title}</p>
                    {deletedAt ? (
                      <time className="wiki-panel-meta" dateTime={deletedAt}>
                        {date.format(new Date(deletedAt))}
                      </time>
                    ) : null}
                    {canWrite && toRoot ? <p className="wiki-panel-meta">{t("restoreFromParent")}</p> : null}
                  </div>
                </div>
                {canWrite ? (
                  <Button
                    disabled={restore.isPending}
                    onClick={() => restore.mutate({ id, toRoot })}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {restore.isPending && restore.variables.id === id ? <Spinner /> : <RotateCcw aria-hidden="true" />}
                    {t(toRoot ? "restoreToRoot" : "restorePage")}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="wiki-panel-empty wiki-panel-empty--centered">
          <div className="wiki-panel-empty-icon">
            <Trash2 aria-hidden="true" size={18} />
          </div>
          <p>{t("trashEmpty")}</p>
        </div>
      )}
      {restore.isError ? (
        <p className="wiki-panel-error" role="alert">
          {t("saveError")}
        </p>
      ) : null}
    </section>
  );
}
