import { registerLeaveGuard, clearLeaveGuard } from "../lib/navigation.js";
import { type RefObject, useEffect, useState } from "react";
import { type CardKind, type CardView, defaultCardView, resolveCardView } from "../../card-preferences.js";
import type { LeaveGuard } from "../lib/navigation.js";
import { useCardPreferences } from "../components/cards/preferences.js";

type Draft = { base: CardView; view: CardView; version: number };

function sameOrder(left: string[], right: string[]) {
  return left.length === right.length && left.every((field, i) => field === right[i]);
}

function equal(left: CardView, right: CardView) {
  return (
    left.lines === right.lines &&
    sameOrder(left.order, right.order) &&
    Object.keys(right.visible).every((key) => left.visible[key] === right.visible[key])
  );
}

export function useCardDraft(kind: CardKind, shared: boolean, guard: RefObject<LeaveGuard | null>) {
  const model = useCardPreferences();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<"cardConflict" | "cardSaveFailed" | "cardReloadFailed" | null>(null);
  const builtIn = defaultCardView(kind, model.custom);
  const version = model.versions[kind];
  const customError = kind === "task" && model.customError;
  const conflict =
    failure === "cardConflict" ||
    failure === "cardReloadFailed" ||
    !!(draft && draft.version !== version && !model.error);
  const view = !shared
    ? model.views[kind]
    : draft
      ? resolveCardView(kind, model.custom, draft.view, builtIn)
      : model.defaults[kind];

  // Preserve the snapshot from the first edit across background refetches.
  useEffect(() => {
    if (!draft) return;
    const entry: LeaveGuard = {
      messageKey: "cardDiscardDraft",
      discard() {
        setDraft(null);
        setFailure(null);
      },
    };
    return registerLeaveGuard(guard, entry);
  }, [draft, guard]);

  function discard() {
    if (guard.current?.messageKey === "cardDiscardDraft") clearLeaveGuard(guard);
    setDraft(null);
    setFailure(null);
  }
  function stage(next: CardView) {
    const base = draft?.base ?? model.defaults[kind];
    if (equal(next, base)) discard();
    else setDraft({ base, view: next, version: draft?.version ?? version });
  }
  function change(field: string, value: boolean | CardView["lines"] | string[] | undefined) {
    if (pending || (field === "order" && customError)) return;
    if (!shared) {
      model.change(kind, field, value);
      return;
    }
    if (customError || model.error) return;
    if (field === "order") stage({ ...view, order: Array.isArray(value) ? value : builtIn.order });
    else if (field === "lines") stage({ ...view, lines: typeof value === "number" ? value : 0 });
    else stage({ ...view, visible: { ...view.visible, [field]: !!value } });
  }
  async function save() {
    if (!shared || !draft || pending || model.error || customError || conflict) return;
    setPending(true);
    try {
      await model.save(kind, view, draft.version);
      discard();
    } catch (error) {
      setFailure(error instanceof Error && error.message === "conflict" ? "cardConflict" : "cardSaveFailed");
    } finally {
      setPending(false);
    }
  }
  async function reload() {
    setPending(true);
    try {
      await model.reload();
      discard();
    } catch {
      setFailure("cardReloadFailed");
    } finally {
      setPending(false);
    }
  }
  return {
    model,
    view,
    change,
    pending,
    save,
    discard,
    reload,
    customError,
    conflict,
    failure: conflict && failure !== "cardReloadFailed" ? ("cardConflict" as const) : failure,
    dirty: !!draft,
    reset: () => (shared ? stage(builtIn) : model.reset(kind)),
    isDefault: equal(view, builtIn),
    resetOrder: shared ? !sameOrder(view.order, builtIn.order) : model.overridden(kind, "order"),
  };
}
