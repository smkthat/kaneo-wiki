import {
  type CardKind,
  type CardPreferences,
  type CardView,
  cardKinds,
  isCardOrderField,
  isCardPreferences,
} from "../../../card-preferences.js";
import type { WikiScope } from "../wiki-data.js";

export type Personal = Partial<Record<CardKind, CardPreferences>>;
export type PriorityStyle = "classic" | "marks";
type Read = (key: string) => string | null;
export const storageKey = (scope: WikiScope) =>
  `wiki:card-display:v1:${JSON.stringify([scope.userId, scope.workspaceId, scope.projectId])}`;

export function readPersonal(read: Read, scope: WikiScope): Personal {
  const raw = read(storageKey(scope));
  const result: Personal = {};
  if (!raw) return result;
  try {
    const parsed = JSON.parse(raw);
    for (const kind of cardKinds) {
      const entry = parsed?.[kind];
      if (Array.isArray(entry?.order)) {
        const keys = new Set<unknown>(entry.order);
        entry.order = [...keys].filter((key) => isCardOrderField(kind, key));
        if (!entry.order.length) delete entry.order;
      }
      if (isCardPreferences(kind, entry)) result[kind] = entry;
    }
  } catch {
    return {};
  }
  return result;
}

// The pilot SDK only exposes week start. Replace this read when it exposes icon style.
export function priorityStyle(read: Read): PriorityStyle {
  try {
    const raw = read("user-preferences");
    if (raw && JSON.parse(raw)?.state?.priorityIconStyle === "classic") return "classic";
  } catch {
    /* Storage may be disabled or corrupt. */
  }
  return "marks";
}

export function changePreference(
  current: CardPreferences,
  inherited: CardView,
  field: string,
  value: boolean | number | string[] | undefined,
): CardPreferences {
  const next = { ...current };
  if (field === "order") {
    if (
      !Array.isArray(value) ||
      (value.length === inherited.order.length && value.every((k, i) => inherited.order[i] === k))
    )
      delete next.order;
    else next.order = value;
  } else if (field === "lines") {
    if (value === inherited.lines || (value !== 0 && value !== 2 && value !== 3)) delete next.lines;
    else next.lines = value;
  } else {
    const visible = { ...next.visible };
    if (typeof value !== "boolean" || value === inherited.visible[field]) delete visible[field];
    else visible[field] = value;
    if (Object.keys(visible).length) next.visible = visible;
    else delete next.visible;
  }
  return next;
}
