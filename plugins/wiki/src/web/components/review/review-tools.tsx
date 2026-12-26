/** Render the review toolbar and its dialog without owning draft transitions. */
import { Dialog } from "@base-ui/react/dialog";
import { Button, Spinner } from "@kaneo/plugin-sdk/ui";
import { ListChecks, MessageSquarePlus, PenLine, X } from "lucide-react";
import type { ReviewData, ReviewProps } from "../../hooks/queries/review/use-review.js";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { WikiConfirm } from "../panel-controls.js";
import { Proposals } from "./proposals.js";
import { Propose } from "./propose.js";
import { useReviewNavigation } from "./review-navigation.js";
import { Discussions } from "./threads.js";
import "./review.css";

type Navigation = ReturnType<typeof useReviewNavigation>;
type View = NonNullable<Navigation["view"]>;

/** Keep the dialog mounted across tab changes so focus stays inside the review. */
export function ReviewTools(props: ReviewProps) {
  const t = useWikiT();
  const navigation = useReviewNavigation(props);
  const { view, busy, review, compose, saveFailed } = navigation;
  return (
    <>
      <ReviewToolbar navigation={navigation} />
      <Dialog.Root open={!!view} onOpenChange={navigation.onOpenChange}>
        {view && (
          <Dialog.Portal>
            <Dialog.Backdrop className="wiki-panel-dialog-backdrop wiki-review-backdrop" />
            <Dialog.Popup className="wiki-review">
              <header className="wiki-review-header">
                <Dialog.Title>{view.kind === "suggest" ? t("reviewSuggest") : t("reviewTitle")}</Dialog.Title>
                <Dialog.Description>
                  {review.denied ? t("reviewAccessUnavailable") : review.page.title}
                </Dialog.Description>
                <Button
                  size="sm"
                  type="button"
                  variant={view.kind === "comments" ? "secondary" : "ghost"}
                  disabled={busy || review.denied}
                  aria-pressed={view.kind === "comments"}
                  onClick={() => navigation.switchTab("comments")}
                >
                  {t("reviewComments")}
                </Button>
                <Button
                  size="sm"
                  type="button"
                  variant={view.kind === "changes" ? "secondary" : "ghost"}
                  disabled={busy || review.denied}
                  aria-pressed={view.kind === "changes"}
                  onClick={() => navigation.switchTab("changes")}
                >
                  {t("reviewSuggestions")}
                </Button>
                {view.kind !== "suggest" && !review.denied && (
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={t("reviewNewSuggestion")}
                    title={t("reviewNewSuggestion")}
                    size="icon-sm"
                    disabled={busy}
                    onClick={() => void compose("suggest")}
                  >
                    <PenLine size={15} />
                  </Button>
                )}
                <Dialog.Close
                  render={<Button type="button" variant="ghost" size="icon-sm" />}
                  aria-label={t("reviewClose")}
                  disabled={busy}
                >
                  <X size={15} />
                </Dialog.Close>
              </header>

              <ReviewFeedback review={review} kind={view.kind} saveFailed={saveFailed} />
              <ReviewContent navigation={navigation} view={view} />
              <WikiConfirm
                open={navigation.confirming}
                onOpenChange={navigation.onDiscardOpenChange}
                title={t("reviewDiscardTitle")}
                description={t("reviewDiscardDescription")}
                destructive
                confirmLabel={t("reviewDiscard")}
                onConfirm={navigation.discard}
              />
            </Dialog.Popup>
          </Dialog.Portal>
        )}
      </Dialog.Root>
    </>
  );
}

/** Expose the editor actions and pending count while preserving the editor selection. */
function ReviewToolbar({ navigation }: { navigation: Navigation }) {
  const t = useWikiT();
  const { busy, review, compose, starting, saveFailed } = navigation;
  const count = review.count;
  const reviewHint = count ? t("reviewPendingCount", { count }) : undefined;
  return (
    <div className="wiki-review-tools">
      <Button
        size="icon-sm"
        variant="ghost"
        type="button"
        aria-label={t("reviewComment")}
        aria-keyshortcuts="Control+Alt+m Meta+Alt+m"
        title={t("reviewCommentShortcut")}
        disabled={busy || review.denied}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => void compose("comments")}
      >
        <MessageSquarePlus size={15} />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        type="button"
        aria-label={t("reviewSuggest")}
        title={t("reviewSuggest")}
        disabled={busy || review.denied}
        onClick={() => void compose("suggest")}
      >
        <PenLine size={15} />
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        type="button"
        aria-label={t("reviewTitle")}
        aria-description={reviewHint}
        title={reviewHint ? `${t("reviewTitle")} · ${reviewHint}` : t("reviewTitle")}
        disabled={busy}
        onMouseDown={(event) => event.preventDefault()}
        onClick={navigation.openReview}
      >
        {starting ? <Spinner /> : <ListChecks size={15} />}
        {count > 0 && <span aria-hidden="true" className="wiki-review-dot" />}
      </Button>
      {saveFailed && <span role="alert">{t("reviewSaveFirst")}</span>}
    </div>
  );
}

/** Keep retry available on a failed refresh, even if review access was revoked. */
function ReviewFeedback({ review, kind, saveFailed }: { review: ReviewData; kind: View["kind"]; saveFailed: boolean }) {
  const t = useWikiT();
  return (
    <>
      {review.trouble && !review.denied && (
        <p role="alert" className="wiki-panel-error">
          {review.conflict && kind === "comments" ? t("reviewCommentConflict") : review.trouble}
        </p>
      )}
      {saveFailed && (
        <p role="alert" className="wiki-panel-error">
          {t("reviewSaveBeforeSuggestion")}
        </p>
      )}
      {(review.failed || review.refreshFailed) && (
        <p className="wiki-panel-error" role="alert">
          {review.denied ? t("reviewAccessRevoked") : review.ready ? t("reviewRefreshFailed") : t("reviewLoadFailed")}
          <Button
            size="sm"
            type="button"
            variant="ghost"
            onClick={() => {
              if (review.denied) review.reset();
              void review.reload();
            }}
          >
            {t("reviewRetry")}
          </Button>
        </p>
      )}
    </>
  );
}

/** Hide unavailable review data and render only the active view. */
function ReviewContent({ navigation, view }: { navigation: Navigation; view: View }) {
  const { review, setDirty } = navigation;
  if (review.failed) return null;
  if (!review.ready) return <Spinner />;
  switch (view.kind) {
    case "suggest":
      return (
        <Propose
          review={review}
          base={view.base}
          initial={view.initial}
          setDirty={setDirty}
          onSent={navigation.onSent}
        />
      );
    case "comments":
      return (
        <Discussions review={review} initial={view.discussion} setDirty={setDirty} onExplore={navigation.onExplore} />
      );
    case "changes":
      return (
        <Proposals
          review={review}
          initialId={view.id}
          selection={view.selection}
          onDiscuss={navigation.onDiscuss}
          onRevise={navigation.onRevise}
        />
      );
  }
}
