/** Coordinate review navigation, draft protection and saving before composition. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WikiPage } from "../../../contracts.js";
import type { ReviewSuggestion } from "../../../shared/review/contracts.js";
import { type ReviewProps, useReview } from "../../hooks/queries/review/use-review.js";
import { useHighlights } from "./highlights.js";
import { commentAnchor, selectedRange } from "./review-selection.js";
import type { Discussion } from "./threads.js";

type View =
  | { kind: "comments"; discussion: Discussion }
  | { kind: "suggest"; base: WikiPage; initial?: ReviewSuggestion }
  | { kind: "changes"; id?: string; selection?: ReturnType<typeof selectedRange> };

/** Warn on browser navigation only while a comment or suggestion has unsaved edits. */
function useDraftWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    /** Request the browser's native confirmation before leaving the page. */
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}

/** Keep the current view until a pending write settles or the user confirms a discard. */
export function useReviewNavigation(props: ReviewProps) {
  const { editor, page, flush, onBusyChange } = props;
  const [view, setView] = useState<View>();
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState<{ target?: View }>();
  const [starting, setStarting] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const alive = useRef(false);
  const accessVersion = useRef(0);
  const review = useReview(props, !!view);
  const busy = starting || review.pending;

  useLayoutEffect(() => {
    if (!review.denied) return;
    accessVersion.current++;
    setSaveFailed(false);
    setDirty(false);
    setLeaving(undefined);
    setView((current) => (current ? { kind: "changes" } : undefined));
  }, [review.denied]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useDraftWarning(dirty);

  /** Commit a confirmed transition and clear errors from the previous view. */
  function display(next?: View) {
    setDirty(false);
    setLeaving(undefined);
    review.reset();
    setSaveFailed(false);
    setView(next);
  }

  /** An undefined target closes the dialog and still requires a draft check. */
  function show(target?: View) {
    if (busy) return;
    if (dirty) setLeaving({ target });
    else display(target);
  }

  /** Keep the save busy until it settles, but drop its transition on revocation, even if access returns. */
  async function compose(kind: "suggest" | "comments") {
    if (busy || review.denied) return;
    const version = accessVersion.current;
    setStarting(true);
    setSaveFailed(false);
    try {
      const head = flush ? await flush() : page;
      if (!alive.current || version !== accessVersion.current) return;
      if (kind === "suggest") show({ kind, base: head });
      else show({ kind, discussion: { anchor: commentAnchor(editor, head.revision), compose: true } });
    } catch {
      if (alive.current && version === accessVersion.current) setSaveFailed(true);
    } finally {
      if (alive.current) setStarting(false);
    }
  }

  useHighlights(
    editor,
    review.anchors,
    page.revision,
    (id) => {
      if (id) show({ kind: "comments", discussion: { threadId: id } });
      else void compose("comments");
    },
    review.anchorsPending || (!!props.unsaved && !review.failed),
  );
  useEffect(() => {
    onBusyChange?.(dirty || busy);
  }, [dirty, busy, onBusyChange]);

  return {
    review,
    view,
    busy,
    starting,
    saveFailed,
    setDirty,
    compose,
    openReview: () => show({ kind: "changes", selection: selectedRange(editor, page.revision) }),
    switchTab: (kind: "comments" | "changes") => {
      if (view?.kind !== kind) show(kind === "comments" ? { kind, discussion: {} } : { kind });
    },
    onOpenChange: (open: boolean) => {
      if (!open) show();
    },
    confirming: !!leaving,
    onDiscardOpenChange: (open: boolean) => {
      if (!open) setLeaving(undefined);
    },
    discard: () => display(leaving?.target),
    /** Submission already saved the draft, so a second discard check would be incorrect. */
    onSent: (id: string) => display({ kind: "changes", id }),
    onExplore: (id: string) => show({ kind: "changes", id }),
    onDiscuss: (suggestionId: string) => show({ kind: "comments", discussion: { suggestionId, compose: true } }),
    /** Base an alternative on the proposal's original content, even after the page advances. */
    onRevise: (initial: ReviewSuggestion) =>
      show({
        kind: "suggest",
        base: { ...page, revision: initial.baseRevision, content: initial.baseContent },
        initial,
      }),
  };
}
