import { splitWikiSource } from "../../domain/source-body.js";
import { Button } from "@kaneo/plugin-sdk/ui";
import { useT } from "@kaneo/plugin-sdk/web";
import { Check, MessageSquarePlus, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReviewAnchor, ReviewThread } from "../../review.js";
import { parseWikiMarkdown } from "../editor/markdown.js";
import { WikiEditor } from "../editor/wiki-editor.js";
import { WikiConfirm, WikiSelect } from "../wiki-panel-controls.js";
import type { ReviewData } from "./data.js";
import { Byline, Message, MessageField } from "./message.js";
import { anchorHighlights, reviewCodec } from "./model.js";

export type Discussion = {
  anchor?: ReviewAnchor;
  suggestionId?: string;
  threadId?: string;
  compose?: boolean;
};
type Draft = { threadId?: string; edit?: string; body: string };
type Delete = { thread: ReviewThread; comment?: string };

function Context({ review, active, select }: { review: ReviewData; active?: string; select: (id: string) => void }) {
  const t = useT();
  const { page, scope, threads } = review;
  const root = useRef<HTMLDivElement>(null);
  const decorations = useMemo(() => {
    const editor = reviewCodec();
    try {
      const boundary = splitWikiSource(page.content);
      if (boundary.kind === "ambiguous") return undefined;
      const doc = parseWikiMarkdown(editor, boundary.body);
      return anchorHighlights(doc, threads, page.revision, active);
    } catch {
      return undefined;
    } finally {
      editor.destroy();
    }
  }, [threads, page.revision, page.content, active]);
  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      root.current?.querySelector(".wiki-comment-active")?.scrollIntoView?.({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return (
    <section
      className="wiki-review-context"
      ref={root}
      aria-label={t("reviewPublishedPage")}
      onClickCapture={(event) => {
        if (!(event.target instanceof Element)) return;
        const mark = event.target.closest<HTMLElement>("[data-wiki-thread]");
        if (mark?.dataset.wikiThread) select(mark.dataset.wikiThread);
      }}
    >
      <h3>{page.title}</h3>
      <WikiEditor
        key={page.revision}
        value={page.content}
        scope={scope}
        pageId={page.id}
        revision={page.revision}
        decorations={decorations}
        editable={false}
      />
    </section>
  );
}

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
  const t = useT();
  const { threads, names, scope, pending } = review;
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
    review
      .save((api, path) => {
        if (!threadId)
          return api.post(`${path}/threads`, {
            body,
            anchor,
            suggestionId: attached ? initial.suggestionId : undefined,
          });
        const url = `${path}/threads/${threadId}/comments`;
        return edit ? api.patch(`${url}/${edit}`, { body }) : api.post(url, { body });
      })
      .then(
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
      <Context review={review} active={active} select={highlight} />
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
        {items.map((thread) => {
          const url = `/threads/${thread.id}`;
          const selected = thread.id === active;
          const linked = thread.suggestionId;
          const action = thread.resolvedAt ? t("reviewReopen") : t("reviewResolve");
          return (
            <article
              key={thread.id}
              className="wiki-review-thread"
              data-active={selected || undefined}
              data-review-id={thread.id}
            >
              <div className="wiki-review-row">
                <button
                  type="button"
                  className="wiki-review-quote"
                  disabled={!thread.mappedAnchor || !!thread.resolvedAt}
                  onClick={() => setActive(thread.id)}
                >
                  {thread.anchor && !thread.mappedAnchor && <>{t("reviewTextRemoved")} · </>}
                  {thread.anchor?.quote ||
                    (thread.anchor
                      ? t("reviewSelectedBlock")
                      : linked
                        ? t("reviewOnSuggestion")
                        : t("reviewEntirePage"))}
                </button>
                <Button
                  type="button"
                  aria-label={action}
                  title={action}
                  variant="ghost"
                  size="icon-xs"
                  disabled={pending || typing}
                  onClick={() =>
                    void review
                      .save((api, path) => api.patch(path + url, { resolved: !thread.resolvedAt }))
                      .catch(() => {})
                  }
                >
                  {thread.resolvedAt ? <RotateCcw size={15} /> : <Check size={15} />}
                </Button>
                {thread.authorId === scope.userId &&
                  thread.comments.every((comment) => comment.authorId === scope.userId) && (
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
        })}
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
            const url = `/threads/${removing.thread.id}${removing.comment ? `/comments/${removing.comment}` : ""}`;
            review
              .save((api, path) => api.delete(path + url))
              .then(
                () => remove(undefined),
                () => {},
              );
          }}
        />
      </section>
    </div>
  );
}
