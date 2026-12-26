/** Retain a manual editor's base revision and changes for recovery across remounts. */
import { type RefObject, useEffect, useRef, useState } from "react";
import type { WikiPage } from "../../contracts.js";
import { clearLeaveGuard, type LeaveGuard, registerLeaveGuard } from "../lib/navigation.js";
import { type Draft, forgetDraft, readDraft, retainDraft } from "../lib/page-draft.js";
import type { WikiScope } from "../lib/wiki-data.js";

export type PageDraftOptions = {
  scope: WikiScope;
  guard: RefObject<LeaveGuard | null>;
  formKey: string;
  page?: WikiPage;
  onLeave: () => void;
  onSave: (page: WikiPage) => void;
};

/** Only changes to the title or source require a leave guard. */
function changed(base: Draft, value: Pick<Draft, "title" | "content">) {
  return value.title !== base.title || value.content !== base.content;
}

/** Own the leave guard while dirty. The caller remounts the editor for each user and form key. */
export function usePageDraft({ scope, guard, formKey, page, onLeave, onSave }: PageDraftOptions, hasConflict: boolean) {
  const key = JSON.stringify([scope.userId, formKey]);
  const initial = readDraft(key);
  const [base, setBase] = useState<Draft>(
    () =>
      initial?.base ?? {
        title: page?.title ?? "",
        content: page?.content ?? "",
        expectedRevision: page?.revision ?? 0,
      },
  );
  const [draft, setDraft] = useState(() => initial?.value ?? base);
  const dirty = changed(base, draft);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A material change can advance the revision without changing the original document.
  useEffect(() => {
    if (!page || hasConflict || page.revision <= base.expectedRevision || changed(base, page)) return;
    setBase({ ...base, expectedRevision: page.revision });
    setDraft((previous) => ({ ...previous, expectedRevision: page.revision }));
  }, [base, page, hasConflict]);

  useEffect(() => {
    if (!dirty) return;
    retainDraft({ key, base, value: draft });
    return registerLeaveGuard(guard, {
      messageKey: "leaveDraft",
      discard: () => {
        forgetDraft(key);
        onLeave();
      },
    });
  }, [base, dirty, draft, guard, key, onLeave]);

  /** Clear the stored draft by key without checking its version. Only a mounted editor clears its guard. */
  function clearDraft() {
    forgetDraft(key);
    if (mounted.current) clearLeaveGuard(guard);
  }

  /** Notify the originating view only while it is still open. */
  function saved(page: WikiPage) {
    clearDraft();
    if (mounted.current) onSave(page);
  }

  /** Replace the base only after explicit review. Undoing all edits releases the guard. */
  function replaceDraft(next: Draft, nextBase?: Draft) {
    if (!changed(nextBase ?? base, next)) clearDraft();
    if (nextBase) setBase(nextBase);
    setDraft(next);
  }

  return { base, draft, dirty, replaceDraft, clearDraft, saved };
}
