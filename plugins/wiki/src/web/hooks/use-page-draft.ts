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

  /** Only a mounted editor may release its leave guard. */
  function clearDraft() {
    forgetDraft(key);
    if (mounted.current) clearLeaveGuard(guard);
  }

  /** Recovery reuses the submitted object until an edit replaces it, even across remounts. */
  function saved(page: WikiPage, submitted: Draft) {
    const retained = readDraft(key);
    if (draft !== submitted || (retained && retained.value !== submitted)) return;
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
