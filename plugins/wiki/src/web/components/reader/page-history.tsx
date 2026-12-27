/** Render the page history dialog and synchronize successful restores with the selected page. */
import { Dialog } from "@base-ui/react/dialog";
import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import { isPluginApiError, useKaneoApi } from "@kaneo/plugin-sdk/web";
import { type WikiTranslate, useWikiT } from "../../hooks/use-wiki-t.js";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Columns2, History, RotateCcw, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { pagePath, type Revision, type WikiPage } from "../../../contracts.js";
import { RevisionComparison } from "../comparison/revision-comparison.js";
import { type PreviewContext, RevisionPreview } from "../comparison/revision-preview.js";
import { LoadState } from "../primitives.js";
import { useWorkspaceApi } from "../../hooks/use-workspace-api.js";
import { type WikiScope, wikiFreshness, wikiKey } from "../../lib/wiki-data.js";
import { WikiConfirm } from "../panel-controls.js";
import { type Confirmation, type RestoreRequest, restoreEligibility, useHistoryReview } from "./use-history-review.js";
import "../comparison/history.css";

const REVISION_BATCH = 20;
type Selection = ReturnType<typeof useHistoryReview>;

/** Fall back to an anonymous label if workspace membership cannot be loaded. */
function useHistoryAuthor(scope: WikiScope) {
  const t = useWikiT();
  const kaneo = useKaneoApi();
  const members = useQuery({
    ...wikiFreshness,
    queryKey: ["wiki", scope.userId, scope.workspaceId, "members"],
    queryFn: () =>
      kaneo.get<{ id: string; name: string; image: string | null }[]>(
        `/workspace/${encodeURIComponent(scope.workspaceId)}/members`,
      ),
    retry: false,
  });
  const names = new Map((members.isError ? [] : (members.data ?? [])).map((member) => [member.id, member.name]));
  const author = (id: string | null) => (id ? names.get(id) || t("comparisonUnknownAuthor") : t("comparisonImported"));
  return author;
}

/** Show both revision numbers and warn when the revision predates material tracking. */
function confirmationDescription(t: WikiTranslate, confirmation: Confirmation | null, selected: Revision | undefined) {
  if (!confirmation) return undefined;
  const text = t("restoreRevisionConfirm", { source: confirmation.source, head: confirmation.expectedRevision });
  return selected?.materials ? text : text + " " + t("legacyMaterials");
}

/** Load available revisions and close only after the restored page has been refreshed. */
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
  const author = useHistoryAuthor(scope);
  const client = useQueryClient();
  const [choice, setChoice] = useState<RestoreRequest["deletedTags"]>();
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const path = `${pagePath(scope.projectId, page.id)}/revisions`;
  const key = wikiKey(scope);
  const history = useInfiniteQuery({
    ...wikiFreshness,
    queryKey: [...key, "revisions", page.id],
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) =>
      api.get<Revision[]>(`${path}?limit=${REVISION_BATCH}${pageParam ? `&before=${pageParam}` : ""}`),
    getNextPageParam: (batch) => (batch.length === REVISION_BATCH ? batch.at(-1)?.revision : undefined),
  });
  const restore = useMutation({
    mutationFn: ({ source, expectedRevision, deletedTags }: RestoreRequest) =>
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
  const selection = useHistoryReview(revisions, page.revision, restore.isPending, () => {
    setConfirmation(null);
    restore.reset();
    setChoice(undefined);
  });
  const eligibility = restoreEligibility({
    canRestore,
    selection,
    confirmation,
    choice,
    history,
    restore,
  });
  useEffect(() => {
    if (!eligibility.canConfirm) setConfirmation(null);
    if (!canRestore) setChoice(undefined);
  }, [canRestore, eligibility.canConfirm]);

  const date = new Intl.DateTimeFormat(t("locale"), {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const context = { scope, pageId: page.id, author, date, onAssetClick };
  const error = history.isError && !history.isFetchNextPageError;
  const { selected } = selection;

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
          <HistoryHeader
            page={page}
            selection={selection}
            error={error}
            canRestore={canRestore}
            disabled={eligibility.disabled}
            pending={restore.isPending}
            onRestore={(request) => {
              restore.reset();
              setConfirmation(request);
            }}
          />
          {canRestore && eligibility.warning === "nameTaken" && (
            <p role="alert" className="wiki-panel-error wiki-history-warning">
              {t("labelRestoreNameTaken")}
            </p>
          )}
          {eligibility.warning === "stale" && (
            <div role="alert" className="wiki-panel-error wiki-history-warning">
              {t("restoreConflict")}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={history.isFetching}
                onClick={() => {
                  selection.showLatest();
                  restore.reset();
                  void client.invalidateQueries({ queryKey: key });
                }}
              >
                {t("latestRevision")}
              </Button>
            </div>
          )}
          {downloadStatus}
          <HistoryContent history={history} error={error} selection={selection} context={context} />
          <LabelRecovery selection={selection} canRestore={canRestore} choice={choice} onChange={setChoice} />
          <WikiConfirm
            confirmLabel={t("restoreRevision")}
            description={confirmationDescription(t, confirmation, selected)}
            error={restore.isError ? t("saveError") : undefined}
            onConfirm={() => {
              if (eligibility.canConfirm && confirmation && !restore.isPending)
                restore.mutate({ ...confirmation, deletedTags: choice });
            }}
            onOpenChange={(open) => {
              if (!open) setConfirmation(null);
            }}
            open={eligibility.open}
            pending={restore.isPending}
            returnFocus={confirmation?.trigger}
            title={t("restoreRevision")}
          />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Explain missing labels to readers and offer decisions only to users allowed to restore. */
function LabelRecovery({
  selection,
  canRestore,
  choice,
  onChange,
}: {
  selection: Selection;
  canRestore: boolean;
  choice: RestoreRequest["deletedTags"];
  onChange: (choice: NonNullable<RestoreRequest["deletedTags"]>) => void;
}) {
  const t = useWikiT();
  if (!selection.review || !selection.selected?.missingTags) return null;
  if (!canRestore) return <p className="wiki-panel-notice">{t("labelMissingReadOnly")}</p>;
  return (
    <fieldset>
      <legend>{t("labelMissing")}</legend>
      {(["omit", "recreate"] as const).map((value) => (
        <label key={value}>
          <input type="radio" name="wiki-label-recovery" checked={choice === value} onChange={() => onChange(value)} />
          {t(value === "omit" ? "labelOmit" : "labelRecreate")}
        </label>
      ))}
    </fieldset>
  );
}

/** Keep the restore trigger available as the keyboard focus target after cancellation. */
function HistoryHeader({
  page,
  selection,
  error,
  canRestore,
  disabled,
  pending,
  onRestore,
}: {
  page: WikiPage;
  selection: Selection;
  error: boolean;
  canRestore: boolean;
  disabled: boolean;
  pending: boolean;
  onRestore: (confirmation: Confirmation) => void;
}) {
  const t = useWikiT();
  const { selected, review, baseline, alternatives, toggleCompare } = selection;
  return (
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
          disabled={disabled}
          onClick={(event) => onRestore({ ...review, trigger: event.currentTarget })}
        >
          <RotateCcw size={14} aria-hidden="true" />
          {t("restoreRevision")}
        </Button>
      )}
      <Dialog.Close
        aria-label={t("close")}
        disabled={pending}
        render={<Button type="button" size="icon-sm" variant="ghost" />}
      >
        <X size={16} aria-hidden="true" />
      </Dialog.Close>
    </header>
  );
}

/** Keep loaded entries and previews available when fetching an older batch fails. */
function HistoryContent({
  history,
  error,
  selection,
  context,
}: {
  history: {
    isPending: boolean;
    hasNextPage: boolean;
    isFetching: boolean;
    isFetchNextPageError: boolean;
    refetch: () => void;
    fetchNextPage: () => void;
  };
  error: boolean;
  selection: Selection;
  context: PreviewContext;
}) {
  const t = useWikiT();
  const { revisions, head, selected, baseline, alternatives, select, setFrom } = selection;
  const { date, author } = context;
  return history.isPending || error ? (
    <div className="wiki-history-state">
      <LoadState error={error} retry={() => void history.refetch()} />
    </div>
  ) : revisions.length ? (
    <div className="wiki-history-layout">
      <nav className="wiki-history-list" aria-label={t("comparisonList")}>
        {revisions.map(({ revision, title, createdAt, authorId, convertedFrom }) => (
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
              {revision === head ? (
                <small>{t("comparisonCurrent")}</small>
              ) : baseline?.revision === revision ? (
                <small>{t("comparisonFrom")}</small>
              ) : null}
            </strong>
            <time dateTime={createdAt}>{date.format(new Date(createdAt))}</time>
            <span>
              {convertedFrom ? t("editorAutomaticConversion") : author(authorId)} · {title}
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
  );
}
