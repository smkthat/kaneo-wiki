import type { EntityDisplay, EntityKind } from "./schema.js";

/** Allow Mention only for users; all entity kinds support inline references, text links and cards. */
export function canCreateEntityDisplay(kind: EntityKind, display: EntityDisplay): boolean {
  return display !== "mention" || kind === "user";
}
