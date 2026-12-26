/** Retain a manual editor's base revision and changes for recovery across remounts. */
import { type RefObject, useEffect, useState } from "react";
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

type Generation = { editor?: Pick<PageDraftOptions, "guard" | "onSave"> };
const generations = new WeakMap<Draft, Generation>();

/** Recovery shares a generation with the submitted draft. Each user edit starts a new one. */
function generationOf(draft: Draft): Generation {
  const current = generations.get(draft);
  if (current) return current;
  const generation = {};
  generations.set(draft, generation);
  return generation;
}

/** A material-only revision changes the next precondition without superseding an in-flight save. */
function advanceRevision(draft: Draft, expectedRevision: number) {
  const next = { ...draft, expectedRevision };
  generations.set(next, generationOf(draft));
  return next;
}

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

  // Only the editor currently displaying this generation can accept its save.
  useEffect(() => {
    const generation = generationOf(draft);
    const editor = { guard, onSave };
    generation.editor = editor;
    return () => {
      if (generation.editor === editor) delete generation.editor;
    };
  }, [draft, guard, onSave]);

  // A material change can advance the revision without changing the original document.
  useEffect(() => {
    if (!page || hasConflict || page.revision <= base.expectedRevision || changed(base, page)) return;
    setBase({ ...base, expectedRevision: page.revision });
    setDraft((previous) => advanceRevision(previous, page.revision));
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

  /** Release the current editor's copy on explicit discard or undo. */
  function clearDraft() {
    forgetDraft(key);
    clearLeaveGuard(guard);
  }

  /** Clear only the submitted generation and route success to its current editor, if any. */
  function acknowledge(submitted: Draft) {
    const retained = readDraft(key);
    const generation = generationOf(submitted);
    if (retained && generationOf(retained.value) !== generation) return;
    forgetDraft(key);
    if (!generation.editor) return;
    clearLeaveGuard(generation.editor.guard);
    return generation.editor.onSave;
  }

  /** Replace the base only after explicit review. Undoing all edits releases the guard. */
  function replaceDraft(next: Draft, nextBase?: Draft) {
    if (!changed(nextBase ?? base, next)) clearDraft();
    if (nextBase) setBase(nextBase);
    setDraft(next);
  }

  return { base, draft, dirty, replaceDraft, clearDraft, acknowledge };
}
