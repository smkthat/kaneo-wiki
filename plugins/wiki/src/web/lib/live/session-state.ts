import { splitWikiSource } from "../../../domain/source-body.js";
import type { LabelValue } from "../../../domain/input.js";
import { patchTags, readTags } from "../../../domain/tags.js";
import { MAX_TITLE_LENGTH, type WikiPage } from "../../../contracts.js";
import type { SyncInput, SyncOpen, SyncPeer, SyncResult } from "../../../sync.js";

export function encode(bytes: Uint8Array) {
  let text = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    text += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(text);
}
export function decode(value: string) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

export type Status = "saved" | "pending" | "saving" | "offline" | "stale" | "denied" | "invalid";
export type LabelDraft = {
  base: string;
  source: string;
  colors: LabelValue[];
};
export type Snapshot = {
  labelConflict?: "refreshing" | "ready" | "denied" | "selection";
  labels?: LabelDraft;
  page: WikiPage;
  status: Status;
  title: string;
  titleConflict: boolean;
  dirty: boolean;
  peers: SyncPeer[];
};
export type Exchange = (input: SyncInput) => Promise<SyncResult>;
export const validTitle = (title: string) => !!title.trim() && Array.from(title.trim()).length <= MAX_TITLE_LENGTH;

export type Recovery = {
  labelConflict?: Snapshot["labelConflict"];
  labels?: LabelDraft;
  open: SyncOpen;
  title: string;
  conflict: boolean;
  titleInFlight: boolean;
};
export const pending = new Map<string, Recovery>();
export const getPendingSession = (key: string) => pending.get(key);
export function discardPendingSession(key: string, draft: Recovery) {
  if (pending.get(key) === draft) pending.delete(key);
}
export const hasPendingSession = (key: string) => pending.has(key);

export function resolvedLabels(
  { labels, page, labelConflict, dirty, status }: Snapshot,
  keep: boolean,
): Partial<Snapshot> | undefined {
  if (!labels || !labelConflict || labelConflict === "refreshing") return;
  return {
    labels: !keep
      ? undefined
      : labelConflict === "denied"
        ? labels
        : {
            ...labels,
            base: splitWikiSource(page.content).prefix,
            source: patchTags(page.content, readTags(labels.source)),
          },
    labelConflict: undefined,
    status: status === "pending" && !dirty ? "saved" : status,
  };
}
export function mergeRemotePage(
  state: Snapshot,
  page: WikiPage,
  title: string,
  next: WikiPage,
  input: SyncInput,
  draft: LabelDraft | undefined,
  upToDate: boolean,
): Partial<Snapshot> {
  const local = state.title;
  const untouched = local === title && (!!input.title || title.trim() === page.title);
  const nextTitle = untouched && next.title !== local.trim() ? next.title : local;
  const conflict =
    state.titleConflict || (!input.title && !untouched && next.title !== page.title && nextTitle !== next.title);
  return {
    page: next,
    ...(draft && {
      labels:
        state.labels && draft !== state.labels
          ? {
              ...state.labels,
              base: splitWikiSource(next.content).prefix,
            }
          : undefined,
    }),
    ...(state.labelConflict === "refreshing" && {
      labelConflict: "ready",
    }),
    title: nextTitle,
    titleConflict: conflict,
    status: upToDate && nextTitle.trim() === next.title ? "saved" : "pending",
  };
}

export function initialSnapshot(opened: SyncOpen): Snapshot {
  return {
    page: opened.page,
    status: "saved",
    title: opened.page.title,
    titleConflict: false,
    dirty: false,
    peers: [],
  };
}

export function resumeSnapshot(draft: Recovery, open: SyncOpen, stale: boolean): Partial<Snapshot> {
  const edited = draft.titleInFlight || draft.title.trim() !== draft.open.page.title;
  return {
    labels: draft.labels,
    labelConflict: draft.labelConflict === "refreshing" ? "ready" : draft.labelConflict,
    page: stale ? draft.open.page : open.page,
    status: stale ? "stale" : "pending",
    title: edited || stale ? draft.title : open.page.title,
    titleConflict:
      edited &&
      (draft.conflict || (open.page.title !== draft.open.page.title && draft.title.trim() !== open.page.title)),
  };
}
