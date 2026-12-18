import { Dialog } from "@base-ui/react/dialog";
import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import { isPluginApiError, useKaneoApi } from "@kaneo/plugin-sdk/web";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Columns2, History, RotateCcw, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { pagePath, type Revision, type WikiPage } from "../../../contracts.js";
import { RevisionComparison } from "../comparison/revision-comparison.js";
import { RevisionPreview } from "../comparison/revision-preview.js";
import { LoadState } from "../primitives.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { type WikiScope, wikiFreshness, wikiKey } from "../../lib/wiki-data.js";
import { WikiConfirm } from "../panel-controls.js";
import "../comparison/history.css";

const REVISION_BATCH = 20;
type Review = {
  source: number;
  expectedRevision: number;
  deletedTags?: "omit" | "recreate";
};
export function PageHistory({
  scope,
  page,
  canRestore,
  onClose,
  onAssetClick,
  downloadStatus,
}: {
  scope: WikiScope;
  page: WikiPage;
  canRestore: boolean;
  onClose: () => void;
  onAssetClick: (path: string, revision?: number) => void;
  downloadStatus?: ReactNode;
}) {
  const t = useWikiT();
  const api = useWorkspaceApi(scope);
  const kaneo = useKaneoApi();
  const client = useQueryClient();
  const [review, setReview] = useState<Review>();
  const [choice, setChoice] = useState<"omit" | "recreate">();
  const [from, setFrom] = useState<number>();
  const [confirmation, setConfirmation] = useState<(Review & { trigger: HTMLButtonElement }) | null>(null);
  const path = `${pagePath(scope.projectId, page.id)}/revisions`;
  const key = wikiKey(scope);
  const members = useQuery({
    ...wikiFreshness,
    queryKey: ["wiki", scope.userId, scope.workspaceId, "members"],
    queryFn: () =>
      kaneo.get<{ id: string; name: string; image: string | null }[]>(
        `/workspace/${encodeURIComponent(scope.workspaceId)}/members`,
      ),
    retry: false,
  });
  const history = useInfiniteQuery({
    ...wikiFreshness,
    queryKey: [...key, "revisions", page.id],
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) =>
      api.get<Revision[]>(`${path}?limit=${REVISION_BATCH}${pageParam ? `&before=${pageParam}` : ""}`),
    getNextPageParam: (batch) => (batch.length === REVISION_BATCH ? batch.at(-1)?.revision : undefined),
  });
  const restore = useMutation({
    mutationFn: ({ source, expectedRevision, deletedTags }: Review) =>
      api.post<WikiPage>(`${path}/${source}/restore`, {
        expectedRevision,
        deletedTags,
      }),
    onSuccess: async (current) => {
      client.setQueryData([...key, "page", current.id], current);
      await client.invalidateQueries({ queryKey: key });
      onClose();
    },
    onError: (error) => {
      if (isPluginApiError(error) && error.status === 409) {
        setConfirmation(null);
        setChoice(undefined);
        void client.invalidateQueries({ queryKey: key });
      }
    },
  });
  const revisions = history.data?.pages.flat() ?? [];
  const selected = review ? revisions.find((row) => row.revision === review.source) : revisions[0];
  const alternatives = revisions.filter((row) => row.revision !== selected?.revision);
  const baseline = from ? alternatives.find((row) => row.revision === from) : undefined;
  const conflictMessage =
    isPluginApiError(restore.error) && restore.error.status === 409 ? restore.error.message : null;
  const nameTaken = conflictMessage?.includes("wiki_tag_name_taken");
  const needsChoice = nameTaken || conflictMessage?.includes("wiki_tag_restore_choice");
  const stale = Boolean(
    review &&
    (review.expectedRevision !== page.revision ||
      revisions[0]?.revision !== review.expectedRevision ||
      (conflictMessage !== null && !needsChoice)),
  );
  const canConfirm =
    canRestore &&
    !stale &&
    !history.isError &&
    Boolean(
      selected &&
      confirmation &&
      confirmation.source === selected.revision &&
      confirmation.expectedRevision === page.revision &&
      confirmation.source !== confirmation.expectedRevision,
    );
  useEffect(() => {
    if (!canConfirm) setConfirmation(null);
  }, [canConfirm]);

  function select(source: number) {
    if (restore.isPending) return;
    if (source === from) setFrom(selected?.revision);
    setConfirmation(null);
    restore.reset();
    setChoice(undefined);
    setReview({ source, expectedRevision: page.revision });
  }
  function toggleCompare() {
    if (!selected) return;
    if (from) {
      setFrom(undefined);
      return;
    }
    const previous = alternatives.find((row) => row.revision < selected.revision);
    setFrom((previous ?? alternatives[0])?.revision);
    if (!review) select(selected.revision);
  }
  const date = new Intl.DateTimeFormat(t("locale"), {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const names = new Map((members.isError ? [] : (members.data ?? [])).map((member) => [member.id, member.name]));
  const author = (id: string | null) => (id ? names.get(id) || t("comparisonUnknownAuthor") : t("comparisonImported"));
  const context = { scope, pageId: page.id, author, date, onAssetClick };
  const error = history.isError && !history.isFetchNextPageError;
  const showStale = canRestore && stale && !restore.isPending && !restore.isSuccess;

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !restore.isPending) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="wiki-panel-dialog-backdrop wiki-history-backdrop" />
        <Dialog.Popup className="wiki-history" finalFocus={false}>
          <header className="wiki-history-header">
            <Dialog.Title>
              <History size={16} aria-hidden="true" />
              {t("history")}
            </Dialog.Title>
            <Dialog.Description>{page.title}</Dialog.Description>
            {!error && selected && alternatives.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant={baseline ? "secondary" : "outline"}
                aria-pressed={Boolean(baseline)}
                onClick={toggleCompare}
              >
                <Columns2 size={14} aria-hidden="true" />
                {t("comparisonCompare")}
              </Button>
            )}
            {!error && canRestore && selected && review && selected.revision !== page.revision && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={t("restoreRevision")}
                disabled={restore.isPending || stale || history.isFetching || history.isError}
                onClick={(event) => {
                  restore.reset();
                  setConfirmation({
                    ...review,
                    trigger: event.currentTarget,
                  });
                }}
              >
                <RotateCcw size={14} aria-hidden="true" />
                {t("restoreRevision")}
              </Button>
            )}
            <Dialog.Close
              aria-label={t("close")}
              disabled={restore.isPending}
              render={<Button type="button" size="icon-sm" variant="ghost" />}
            >
              <X size={16} aria-hidden="true" />
            </Dialog.Close>
          </header>
          {nameTaken && !stale && (
            <p role="alert" className="wiki-panel-error wiki-history-warning">
              {t("labelRestoreNameTaken")}
            </p>
          )}
          {showStale && (
            <div role="alert" className="wiki-panel-error wiki-history-warning">
              {t("restoreConflict")}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={history.isFetching}
                onClick={() => {
                  setFrom(undefined);
                  setReview(undefined);
                  restore.reset();
                  void client.invalidateQueries({ queryKey: key });
                }}
              >
                {t("latestRevision")}
              </Button>
            </div>
          )}
          {downloadStatus}
          {history.isPending || error ? (
            <div className="wiki-history-state">
              <LoadState error={error} retry={() => void history.refetch()} />
            </div>
          ) : revisions.length ? (
            <div className="wiki-history-layout">
              <nav className="wiki-history-list" aria-label={t("comparisonList")}>
                {revisions.map(({ revision, title, createdAt, authorId }) => (
                  <Button
                    key={revision}
                    aria-current={selected?.revision === revision ? "true" : undefined}
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="wiki-history-entry"
                    onClick={() => select(revision)}
                  >
                    <strong>
                      {t("revision", { number: revision })}
                      {revision === page.revision ? (
                        <small>{t("comparisonCurrent")}</small>
                      ) : baseline?.revision === revision ? (
                        <small>{t("comparisonFrom")}</small>
                      ) : null}
                    </strong>
                    <time dateTime={createdAt}>{date.format(new Date(createdAt))}</time>
                    <span>
                      {author(authorId)} · {title}
                    </span>
                  </Button>
                ))}
                {history.hasNextPage && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={history.isFetching}
                    onClick={() => void history.fetchNextPage()}
                  >
                    {history.isFetching && <Spinner />}
                    {t(history.isFetching ? "loading" : "olderRevisions")}
                  </Button>
                )}
                {history.isFetchNextPageError && (
                  <p className="wiki-panel-error" role="alert">
                    {t("loadError")}
                  </p>
                )}
              </nav>
              <div className="wiki-history-view">
                {selected ? (
                  baseline ? (
                    <RevisionComparison
                      {...context}
                      selected={selected}
                      baseline={baseline}
                      onSwap={() => select(baseline.revision)}
                      onBaseline={setFrom}
                      options={alternatives.map((row) => ({
                        value: String(row.revision),
                        label: t("revision", { number: row.revision }) + " · " + date.format(new Date(row.createdAt)),
                      }))}
                    />
                  ) : (
                    <RevisionPreview key={selected.revision} {...context} side="after" value={selected} />
                  )
                ) : (
                  <p className="wiki-history-state">{t("comparisonChoose")}</p>
                )}
              </div>
            </div>
          ) : (
            <p className="wiki-history-state">{t("historyEmpty")}</p>
          )}
          {selected?.missingTags && review && (
            <fieldset>
              <legend>{t("labelMissing")}</legend>
              {(["omit", "recreate"] as const).map((value) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="wiki-label-recovery"
                    checked={choice === value}
                    onChange={() => setChoice(value)}
                  />
                  {t(value === "omit" ? "labelOmit" : "labelRecreate")}
                </label>
              ))}
            </fieldset>
          )}
          <WikiConfirm
            confirmLabel={t("restoreRevision")}
            description={
              confirmation
                ? t("restoreRevisionConfirm", {
                    source: confirmation.source,
                    head: confirmation.expectedRevision,
                  }) + (selected?.materials ? "" : ` ${t("legacyMaterials")}`)
                : undefined
            }
            error={restore.isError ? t("saveError") : undefined}
            onConfirm={() => {
              if (canConfirm && confirmation && !restore.isPending)
                restore.mutate({ ...confirmation, deletedTags: choice });
            }}
            onOpenChange={(open) => {
              if (!open) setConfirmation(null);
            }}
            open={canConfirm && (!selected?.missingTags || !!choice)}
            pending={restore.isPending}
            returnFocus={confirmation?.trigger}
            title={t("restoreRevision")}
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
