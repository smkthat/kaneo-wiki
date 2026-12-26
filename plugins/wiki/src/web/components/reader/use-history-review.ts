/** Keep comparison selection and restore eligibility tied to the head seen during review. */
import { isPluginApiError } from "@kaneo/plugin-sdk/web";
import { useState } from "react";
import type { Revision } from "../../../contracts.js";

type Review = { source: number; expectedRevision: number };
export type RestoreRequest = Review & { deletedTags?: "omit" | "recreate" };
export type Confirmation = Review & { trigger: HTMLButtonElement };

/** Pin an explicit selection to the current head. Untouched previews follow new revisions. */
export function useHistoryReview(revisions: Revision[], head: number, pending: boolean, onSelect: () => void) {
  const [review, setReview] = useState<Review>();
  const [from, setFrom] = useState<number>();
  const selected = review ? revisions.find((row) => row.revision === review.source) : revisions[0];
  const alternatives = revisions.filter((row) => row.revision !== selected?.revision);
  const baseline = from ? alternatives.find((row) => row.revision === from) : undefined;

  /** Selecting the baseline swaps both sides. Ignore selection during a restore. */
  function select(source: number) {
    if (pending) return;
    if (source === from) setFrom(selected?.revision);
    onSelect();
    setReview({ source, expectedRevision: head });
  }

  /** Prefer the next older revision and fall back to the newest alternative. */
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

  /** Drop both sides and resume following the latest revision. */
  function showLatest() {
    setFrom(undefined);
    setReview(undefined);
  }

  return { head, revisions, review, selected, alternatives, baseline, select, toggleCompare, setFrom, showLatest };
}

/** Label conflicts allow a fresh choice against the same head. Other conflicts require review. */
function restoreConflict(error: unknown) {
  if (!isPluginApiError(error) || error.status !== 409) return null;
  if (error.message.includes("wiki_tag_name_taken")) return "nameTaken";
  if (error.message.includes("wiki_tag_restore_choice")) return "choice";
  return "stale";
}

/** Both the page and the history must still have the head the reviewer saw. */
function staleReview(review: Review | undefined, head: number, latest: number | undefined, conflict: boolean) {
  return Boolean(review && (review.expectedRevision !== head || latest !== review.expectedRevision || conflict));
}

/** Only confirm the older revision captured against this head. */
function validConfirmation(confirmation: Confirmation | null, selected: Revision | undefined, head: number) {
  return Boolean(
    selected &&
    confirmation &&
    confirmation.source === selected.revision &&
    confirmation.expectedRevision === head &&
    confirmation.source !== confirmation.expectedRevision,
  );
}

/** An outdated review takes priority over a label warning. */
function restoreWarning(
  stale: boolean,
  canRestore: boolean,
  restore: { isPending: boolean; isSuccess: boolean },
  conflict: ReturnType<typeof restoreConflict>,
) {
  if (stale) return canRestore && !restore.isPending && !restore.isSuccess ? "stale" : null;
  return conflict === "nameTaken" ? "nameTaken" : null;
}

/** A missing label decision defers opening the dialog without losing its trigger. */
export function restoreEligibility({
  canRestore,
  selection,
  confirmation,
  choice,
  history,
  restore,
}: {
  canRestore: boolean;
  selection: ReturnType<typeof useHistoryReview>;
  confirmation: Confirmation | null;
  choice: RestoreRequest["deletedTags"];
  history: { isError: boolean; isFetching: boolean };
  restore: { error: unknown; isPending: boolean; isSuccess: boolean };
}) {
  const { review, selected, revisions, head } = selection;
  const conflict = restoreConflict(restore.error);
  const stale = staleReview(review, head, revisions[0]?.revision, conflict === "stale");
  const blocked = stale || history.isError;
  const canConfirm = canRestore && !blocked && validConfirmation(confirmation, selected, head);
  return {
    canConfirm,
    open: canConfirm && (!selected?.missingTags || !!choice),
    disabled: blocked || restore.isPending || history.isFetching,
    warning: restoreWarning(stale, canRestore, restore, conflict),
  };
}
