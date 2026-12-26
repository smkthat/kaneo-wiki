/** Show review proposals and keep decisions scoped to the current filtered list. */
import { Button } from "@kaneo/plugin-sdk/ui";
import { useWikiT } from "../../hooks/use-wiki-t.js";
import { Check, MessageSquare, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { ReviewSuggestion } from "../../../shared/review/contracts.js";
import { WikiSelect } from "../panel-controls.js";
import type { ReviewData } from "../../hooks/queries/review/use-review.js";
import { Byline, Message } from "./message.js";
import { suggestionsWithin } from "./proposal-marks.js";
import { ProposalDiff } from "./proposal-diff.js";

/** Select and compare proposals, allowing decisions only for pending suggestions. */
export function Proposals({
  review,
  initialId,
  selection,
  onDiscuss,
  onRevise,
}: {
  review: ReviewData;
  initialId?: string;
  selection?: { from: number; to: number; revision: number };
  onDiscuss: (id: string) => void;
  onRevise: (row: ReviewSuggestion) => void;
}) {
  const t = useWikiT();
  const statuses = {
    pending: t("reviewPending"),
    accepted: t("reviewAccepted"),
    rejected: t("reviewRejected"),
  };
  const { suggestions, names, page, pending } = review;
  const [status, filter] = useState<ReviewSuggestion["status"] | "all">(initialId ? "all" : "pending");
  const [author, by] = useState("");
  const [selected, select] = useState(() => initialId ?? suggestions.find((row) => row.status === "pending")?.id);
  const [picked, pick] = useState<string[]>([]);
  const [inRange, localize] = useState(false);
  const inside = useMemo(
    () =>
      selection && inRange && selection.revision === page.revision
        ? suggestionsWithin(suggestions, page.content, selection)
        : null,
    [selection, inRange, suggestions, page.content, page.revision],
  );

  const visible = suggestions.filter(
    (item) =>
      (status === "all" || item.status === status) &&
      (!inside || inside.has(item.id)) &&
      (!author || item.authorId === author),
  );
  const current = visible.find((row) => row.id === selected);
  const actionable = visible.filter((row) => row.status === "pending");
  const firstActionable = actionable[0];
  const validSelection = !!current && picked.every((id) => actionable.some((row) => row.id === id));
  const ids = validSelection ? picked : [];
  useEffect(() => {
    if (!current && selected) select(undefined);
    if (!validSelection && picked.length) pick([]);
  }, [current, selected, validSelection, picked.length]);
  const group = current?.groupId
    ? visible.filter(
        (row) =>
          row.groupId === current.groupId &&
          row.authorId === current.authorId &&
          row.baseRevision === current.baseRevision &&
          row.status === "pending",
      )
    : [];
  const [expectedRevision, rebase] = useState(page.revision);
  const [compareHead, showHead] = useState(false);
  const stale = expectedRevision !== page.revision;
  function reset() {
    pick([]);
    select(undefined);
    showHead(false);
    review.reset();
  }
  function act(decision: "accept" | "reject", items: string[]) {
    if (!current || pending || !items.length || items.length > 100 || stale) return;
    review.decide({ expectedRevision, decision, ids: items }).then(
      () => {
        reset();
      },
      () => {},
    );
  }
  return (
    <div className="wiki-review-layout wiki-review-proposals">
      <section className="wiki-review-sidebar" aria-label={t("reviewSuggestedChanges")}>
        <div className="wiki-review-row">
          <WikiSelect
            compact
            hideLabel
            label={t("reviewSuggestionStatus")}
            disabled={pending}
            value={status}
            onChange={(value) => {
              if (!value) return;
              filter(value);
              reset();
            }}
            options={[
              { value: "pending", label: statuses.pending },
              { value: "accepted", label: statuses.accepted },
              { value: "rejected", label: statuses.rejected },
              { value: "all", label: t("reviewAll") },
            ]}
          />
          <WikiSelect
            compact
            hideLabel
            label={t("reviewAuthor")}
            disabled={pending}
            value={author}
            onChange={(value) => {
              by(value ?? "");
              reset();
            }}
            options={[
              { value: "", label: t("reviewAllAuthors") },
              ...Array.from(new Set(suggestions.map((row) => row.authorId)), (value) => ({
                value,
                label: names.get(value) || t("reviewUnknownAuthor"),
              })),
            ]}
          />
          {selection?.revision === page.revision && (
            <Button
              type="button"
              size="xs"
              variant={inRange ? "secondary" : "ghost"}
              aria-pressed={inRange}
              disabled={pending}
              onClick={() => {
                localize(!inRange);
                reset();
              }}
            >
              {t("reviewInSelection")}
            </Button>
          )}
          {firstActionable && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={pending}
              onClick={() => {
                if (!current) select(firstActionable.id);
                pick(ids.length ? [] : actionable.slice(0, 100).map((row) => row.id));
              }}
            >
              {ids.length
                ? t("reviewClearSelection")
                : actionable.length > 100
                  ? t("reviewSelectFirst")
                  : t("reviewSelectAll")}
            </Button>
          )}
        </div>
        {ids.length > 0 && (
          <div className="wiki-review-row">
            <small>{t("reviewSelectedCount", { total: ids.length })}</small>
            <Button
              size="xs"
              variant="secondary"
              type="button"
              disabled={pending || stale || (compareHead && current?.baseRevision !== page.revision)}
              onClick={() => act("accept", ids)}
            >
              {t("reviewAcceptSelected")}
            </Button>
            <Button
              size="xs"
              variant="outline"
              type="button"
              disabled={pending || stale || (compareHead && current?.baseRevision !== page.revision)}
              onClick={() => act("reject", ids)}
            >
              {t("reviewRejectSelected")}
            </Button>
          </div>
        )}
        {visible.map((row, index) => (
          <div key={row.id} className="wiki-review-item" data-active={current?.id === row.id || undefined}>
            {row.status === "pending" && (
              <input
                type="checkbox"
                aria-label={t("reviewSelectSuggestion", { number: index + 1 })}
                checked={ids.includes(row.id)}
                disabled={pending || (ids.length >= 100 && !ids.includes(row.id))}
                onChange={(event) => {
                  if (!current) select(row.id);
                  pick(event.target.checked ? [...ids, row.id] : ids.filter((id) => id !== row.id));
                }}
              />
            )}
            <button
              type="button"
              aria-current={row.id === current?.id}
              disabled={pending}
              onClick={() => {
                select(row.id);
                showHead(false);
              }}
            >
              <Byline {...row} names={names} />
              {row.note ? (
                <Message body={row.note} names={names} />
              ) : (
                <span>
                  {t("reviewRevisionStatus", {
                    revision: row.baseRevision,
                    status: statuses[row.status],
                  })}
                </span>
              )}
            </button>
          </div>
        ))}
        {!visible.length && <p>{t("reviewNoSuggestions")}</p>}
      </section>
      {!current && visible.length > 0 && <p role="status">{t("reviewChooseSuggestion")}</p>}
      {current && (
        <section className="wiki-review-active" aria-label={t("reviewSelectedSuggestion")}>
          {stale && (
            <div className="wiki-review-notice">
              {t("reviewStale")}
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  rebase(page.revision);
                  review.reset();
                  pick([]);
                }}
              >
                {t("reviewOnRevision", { revision: page.revision })}
              </Button>
            </div>
          )}
          <div className="wiki-review-notice">
            <Byline {...current} names={names} />
            {group.length > 1 && (
              <Button
                size="xs"
                type="button"
                variant="outline"
                disabled={pending || group.length > 100}
                onClick={() => pick(group.map((row) => row.id))}
              >
                {t("reviewSelectGroup")}
              </Button>
            )}
            <Button size="xs" type="button" variant="ghost" onClick={() => onDiscuss(current.id)}>
              <MessageSquare size={14} />
              {t("reviewDiscuss")} {review.threads.filter((thread) => thread.suggestionId === current.id).length || ""}
            </Button>
            {current.status === "pending" ? (
              <>
                <Button
                  size="xs"
                  type="button"
                  variant="ghost"
                  title={t("reviewAlternative")}
                  aria-label={t("reviewAlternative")}
                  onClick={() => onRevise(current)}
                >
                  <Undo2 size={14} />
                </Button>
                <Button
                  size="xs"
                  type="button"
                  variant="outline"
                  disabled={pending || stale || (compareHead && current?.baseRevision !== page.revision)}
                  onClick={() => act("reject", [current.id])}
                >
                  <X size={14} />
                  {t("reviewReject")}
                </Button>
                <Button
                  size="xs"
                  type="button"
                  disabled={pending || stale || (compareHead && current?.baseRevision !== page.revision)}
                  onClick={() => act("accept", [current.id])}
                >
                  <Check size={14} />
                  {t("reviewAccept")}
                </Button>
              </>
            ) : (
              <span>
                {t("reviewDecision", {
                  status: statuses[current.status],
                  author: names.get(current.decidedBy ?? "") || t("reviewUnknownAuthor"),
                  revision: current.decisionRevision ?? "—",
                })}
              </span>
            )}
            {current.note && <Message body={current.note} names={names} />}
          </div>
          {current.baseRevision !== page.revision && (
            <div className="wiki-review-notice">
              <span>
                {t("reviewBasedOn", {
                  base: current.baseRevision,
                  current: page.revision,
                })}
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                aria-pressed={compareHead}
                onClick={() => showHead((value) => !value)}
              >
                {compareHead ? t("reviewProposedChanges") : t("reviewPublishedChanges")}
              </Button>
            </div>
          )}
          {compareHead && current.baseRevision !== page.revision ? (
            <ProposalDiff
              key={`${current.id}published-${page.revision}`}
              review={review}
              {...current}
              content={page.content}
              published
            />
          ) : (
            <ProposalDiff key={current.id} review={review} {...current} />
          )}
        </section>
      )}
    </div>
  );
}
