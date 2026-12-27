/** Render retained quotes and scoped discussion actions without navigating to uncertain targets. */
import { Button } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { Check, Pencil, RotateCcw, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import type { ReviewThread } from "../../../shared/review/contracts.js";
import type { ReviewData } from "../../hooks/queries/review/use-review.js";
import { Byline, Message } from "./message.js";

export type Draft = { threadId?: string; edit?: string; body: string };
export type Delete = { thread: ReviewThread; comment?: string };

/** Keep ambiguous quotes readable and discussion actions available without navigating to an unverified range. */
export function ThreadItem({
  thread,
  selected,
  review,
  typing,
  draft,
  composer,
  update,
  remove,
  setActive,
  onExplore,
}: {
  thread: ReviewThread;
  selected: boolean;
  review: ReviewData;
  typing: boolean;
  draft?: Draft;
  composer: () => ReactNode;
  update: (draft: Draft) => void;
  remove: (item: Delete) => void;
  setActive: (id: string) => void;
  onExplore: (id: string) => void;
}) {
  const t = useWikiT();
  const { scope, names, pending } = review;
  const linked = thread.suggestionId;
  const ambiguous = thread.anchorStatus === "ambiguous";
  const action = thread.resolvedAt ? t("reviewReopen") : t("reviewResolve");
  return (
    <article className="wiki-review-thread" data-active={selected || undefined} data-review-id={thread.id}>
      <div className="wiki-review-row">
        <button
          type="button"
          className="wiki-review-quote"
          disabled={ambiguous || !thread.mappedAnchor || !!thread.resolvedAt}
          onClick={() => setActive(thread.id)}
        >
          {ambiguous ? (
            <>{t("reviewAnchorAmbiguous")} · </>
          ) : (
            thread.anchor && !thread.mappedAnchor && <>{t("reviewTextRemoved")} · </>
          )}
          {thread.anchor?.quote ||
            (thread.anchor ? t("reviewSelectedBlock") : linked ? t("reviewOnSuggestion") : t("reviewEntirePage"))}
        </button>
        <Button
          type="button"
          aria-label={action}
          title={action}
          variant="ghost"
          size="icon-xs"
          disabled={pending || typing}
          onClick={() => void review.resolveThread(thread.id, !thread.resolvedAt).catch(() => {})}
        >
          {thread.resolvedAt ? <RotateCcw size={15} /> : <Check size={15} />}
        </Button>
        {thread.authorId === scope.userId && thread.comments.every((comment) => comment.authorId === scope.userId) && (
          <Button
            type="button"
            aria-label={t("reviewDeleteThread")}
            title={t("reviewDeleteThread")}
            variant="ghost"
            size="icon-xs"
            disabled={pending || typing}
            onClick={() => remove({ thread })}
          >
            <Trash2 size={14} />
          </Button>
        )}
      </div>
      {linked && (
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={typing || pending}
          onClick={() => onExplore(linked)}
        >
          {t("reviewViewSuggestion")}
        </Button>
      )}
      {thread.comments.map((comment) => (
        <div key={comment.id} className="wiki-review-comment">
          <div className="wiki-review-row">
            <Byline {...comment} names={names} />
            {comment.updatedAt !== comment.createdAt && <small>{t("reviewEdited")}</small>}
            {comment.authorId === scope.userId && (
              <>
                <Button
                  type="button"
                  aria-label={t("reviewEditComment")}
                  title={t("reviewEditComment")}
                  variant="ghost"
                  size="icon-xs"
                  disabled={pending || typing}
                  onClick={() =>
                    update({
                      threadId: thread.id,
                      edit: comment.id,
                      body: comment.body,
                    })
                  }
                >
                  <Pencil size={14} />
                </Button>
                <Button
                  type="button"
                  aria-label={t("reviewDeleteComment")}
                  title={t("reviewDeleteComment")}
                  variant="ghost"
                  size="icon-xs"
                  disabled={pending || typing}
                  onClick={() => remove({ thread, comment: comment.id })}
                >
                  <Trash2 size={14} />
                </Button>
              </>
            )}
          </div>
          {draft?.edit === comment.id ? composer() : <Message body={comment.body} names={names} />}
        </div>
      ))}
      {thread.resolvedAt ? (
        <small>
          {t("reviewResolvedBy", {
            author: names.get(thread.resolvedBy ?? "") || t("reviewUnknownAuthor"),
          })}
        </small>
      ) : draft?.threadId === thread.id && !draft.edit ? (
        composer()
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={pending || typing || thread.comments.length >= 100}
          onClick={() => {
            setActive(thread.id);
            update({ threadId: thread.id, body: "" });
          }}
        >
          {t("reviewReply")}
        </Button>
      )}
    </article>
  );
}
