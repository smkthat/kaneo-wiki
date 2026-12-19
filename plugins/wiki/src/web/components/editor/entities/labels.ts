import type { PlainKeys } from "../../../../shared/i18n/locale.js";
import { type WikiTranslate } from "../../../hooks/use-wiki-t.js";
import type { EntityDisplay, EntityKind } from "../../../../shared/document/entities/schema.js";
import type { entityTranslations } from "../../../../shared/document/entities/translations.js";

type EntityKey = PlainKeys<(typeof entityTranslations)["en-US"]>;

export const displayKeys = {
  inline: "entityInline",
  mention: "entityMention",
  link: "entityLink",
  card: "entityCard",
} satisfies Record<EntityDisplay, EntityKey>;

export const kindKeys = {
  page: {
    label: "entityPage",
    loading: "entityLoadingPage",
    unavailable: "entityUnavailablePage",
  },
  task: {
    label: "entityTask",
    loading: "entityLoadingTask",
    unavailable: "entityUnavailableTask",
  },
  project: {
    label: "entityProject",
    loading: "entityLoadingProject",
    unavailable: "entityUnavailableProject",
  },
  user: {
    label: "entityUser",
    loading: "entityLoadingUser",
    unavailable: "entityUnavailableUser",
  },
} satisfies Record<EntityKind, { label: EntityKey; loading: EntityKey; unavailable: EntityKey }>;

const roleKeys = new Map<string, EntityKey>([
  ["owner", "entityOwner"],
  ["admin", "entityAdmin"],
  ["member", "entityMember"],
  ["viewer", "entityViewer"],
]);

const statusKeys = new Map<string, EntityKey>([
  ["to-do", "entityToDo"],
  ["in-progress", "entityInProgress"],
  ["in-review", "entityInReview"],
  ["done", "entityDone"],
  ["planned", "entityPlanned"],
  ["archived", "entityArchived"],
]);

const priorityKeys = new Map<string, EntityKey>([
  ["low", "entityLowPriority"],
  ["medium", "entityMediumPriority"],
  ["high", "entityHighPriority"],
  ["urgent", "entityUrgentPriority"],
]);

// Only known host values are translation keys. Custom names are workspace data.
function label(value: string, keys: Map<string, EntityKey>, t: WikiTranslate) {
  const key = keys.get(value);
  return key ? t(key) : value;
}

export function roleLabel(roles: string, t: WikiTranslate) {
  return roles
    .split(",")
    .filter(Boolean)
    .map((role) => label(role, roleKeys, t))
    .join(", ");
}

export function statusLabel(status: string, t: WikiTranslate) {
  return label(status, statusKeys, t);
}

export function priorityLabel(priority: string, t: WikiTranslate) {
  return label(priority, priorityKeys, t);
}
