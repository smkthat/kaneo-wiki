import { Button } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { MessageSquarePlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReviewAnchor } from "../../../shared/review/contracts.js";
import { WikiConfirm, WikiSelect } from "../panel-controls.js";
import type { ReviewData } from "../../hooks/queries/review/use-review.js";
import { MessageField } from "./message.js";
import { DiscussionContext } from "./discussion-context.js";
import { ThreadItem, type Draft, type Delete } from "./thread-item.js";

export type Discussion = {
  anchor?: ReviewAnchor;
  suggestionId?: string;
  threadId?: string;
  compose?: boolean;
};

export function Discussions({
  review,
  initial,
  setDirty,
  onExplore,
}: {
  review: ReviewData;
  initial: Discussion;
  setDirty: (dirty: boolean) => void;
  onExplore: (id: string) => void;
}) {
  const t = useWikiT();
  const { threads, names, pending } = review;
  const [active, setActive] = useState(initial.threadId);
  const [draft, setDraft] = useState<Draft | undefined>(initial.compose ? { body: "" } : undefined);
  const [removing, remove] = useState<Delete>();
  const [filter, setFilter] = useState<"open" | "resolved" | "all">("open");
  const [attached, setAttached] = useState(Boolean(initial.suggestionId));
  const list = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState(initial.anchor);
  function update(value?: Draft) {
    setDirty(!!value?.body.trim());
    setDraft(value);
  }
  const typing = !!draft?.body.trim();
  const staleAnchor = !!anchor && !draft?.threadId && (review.page.revision > anchor.revision || review.conflict);
  const items = threads.filter(
    (thread) =>
      (!attached || thread.suggestionId === initial.suggestionId) &&
      (filter === "all" || (filter === "resolved" ? !!thread.resolvedAt : !thread.resolvedAt)),
  );
  const detached =
    !!draft?.threadId &&
    !items.some(
      (thread) =>
        thread.id === draft.threadId &&
        (draft.edit ? thread.comments.some((comment) => comment.id === draft.edit) : !thread.resolvedAt),
    );
  function highlight(id: string) {
    if (typing) return;
    setFilter("all");
    setAttached(false);
    setActive(id);
    requestAnimationFrame(() =>
      list.current?.querySelector(`[data-review-id="${id}"]`)?.scrollIntoView?.({ block: "nearest" }),
    );
  }
  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() =>
      list.current?.querySelector(`[data-review-id="${active}"]`)?.scrollIntoView?.({ block: "nearest" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [active]);
  function submit() {
    if (!draft?.body.trim() || pending || detached || staleAnchor) return;
    const { body, threadId, edit } = draft;

    const request = !threadId
      ? review.createThread({ body, anchor, suggestionId: attached ? initial.suggestionId : undefined })
      : edit
        ? review.editComment(threadId, edit, body)
        : review.createComment(threadId, body);
    request.then(
      () => {
        update();
        setAnchor(undefined);
        if (!threadId) setFilter("open");
      },
      () => {},
    );
  }
  function composer() {
    if (!draft) return null;
    const title = draft.edit ? t("reviewEditComment") : draft.threadId ? t("reviewReply") : t("reviewAddComment");
    return (
      <div className="wiki-review-compose" inert={pending}>
        {!draft.threadId && (
          <small>
            {anchor?.quote ||
              (anchor ? t("reviewSelectedBlock") : attached ? t("reviewThisSuggestion") : t("reviewWholePage"))}
          </small>
        )}
        {staleAnchor && (
          <div role="status">
            {t("reviewAnchorChanged")}
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setAnchor(undefined);
                review.reset();
              }}
            >
              {t("reviewCommentOnPage")}
            </Button>
          </div>
        )}
        <MessageField
          label={title}
          names={names}
          value={draft.body}
          onChange={(body) => update({ ...draft, body })}
          onSubmit={submit}
        />
        <div className="wiki-review-row">
          <Button size="xs" type="button" disabled={pending || !typing || detached || staleAnchor} onClick={submit}>
            {draft.edit ? t("reviewSaveChanges") : draft.threadId ? t("reviewSendReply") : t("reviewPostComment")}
          </Button>
          <Button
            size="xs"
            type="button"
            variant="ghost"
            disabled={pending}
            onClick={() => {
              update();
              setAnchor(undefined);
            }}
          >
            {t("reviewCancel")}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="wiki-review-layout">
      <DiscussionContext review={review} active={active} select={highlight} />
      <section ref={list} className="wiki-review-sidebar" aria-label={t("reviewDiscussions")}>
        <div className="wiki-review-row">
          <WikiSelect
            compact
            hideLabel
            label={t("reviewCommentStatus")}
            value={filter}
            disabled={typing}
            onChange={(value) => {
              if (!value) return;
              setFilter(value);
              update();
            }}
            options={[
              { value: "open", label: t("reviewOpen") },
              { value: "resolved", label: t("reviewResolved") },
              { value: "all", label: t("reviewAll") },
            ]}
          />
          {initial.suggestionId && (
            <Button variant="outline" type="button" size="xs" disabled={typing} onClick={() => setAttached(!attached)}>
              {attached ? t("reviewShowAllThreads") : t("reviewShowRelated")}
            </Button>
          )}
          <Button
            aria-label={t("reviewNewComment")}
            title={t("reviewNewComment")}
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={typing || pending}
            onClick={() => {
              setAnchor(undefined);
              update({ body: "" });
            }}
          >
            <MessageSquarePlus size={16} />
          </Button>
        </div>
        {detached && draft && (
          <div role="status">
            {t("reviewDiscussionChanged")}
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={pending}
              onClick={() => {
                setAttached(false);
                setAnchor(undefined);
                update({ body: draft.body });
              }}
            >
              {t("reviewStartDiscussion")}
            </Button>
          </div>
        )}
        {draft && (!draft.threadId || detached) && composer()}
        {!items.length && !draft && (
          <p>
            {filter === "all"
              ? t("reviewNoComments")
              : filter === "resolved"
                ? t("reviewNoResolvedComments")
                : t("reviewNoOpenComments")}
          </p>
        )}

        {items.map((thread) => (
          <ThreadItem
            key={thread.id}
            thread={thread}
            selected={thread.id === active}
            review={review}
            typing={typing}
            draft={draft}
            composer={composer}
            update={update}
            remove={remove}
            setActive={setActive}
            onExplore={onExplore}
          />
        ))}
        <WikiConfirm
          open={!!removing}
          onOpenChange={(open) => {
            if (!open) remove(undefined);
          }}
          title={removing?.comment ? t("reviewDeleteCommentTitle") : t("reviewDeleteThreadTitle")}
          destructive
          confirmLabel={t("reviewDelete")}
          pending={pending}
          error={review.trouble ?? undefined}
          onConfirm={() => {
            if (!removing) return;

            const request = removing.comment
              ? review.deleteComment(removing.thread.id, removing.comment)
              : review.deleteThread(removing.thread.id);
            request.then(
              () => remove(undefined),
              () => {},
            );
          }}
        />
      </section>
    </div>
  );
}
