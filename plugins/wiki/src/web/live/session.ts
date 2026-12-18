import { splitWikiSource } from "../../domain/source-body.js";
import type { LabelValue } from "../../domain/input.js";
import { labelSelectionChanged } from "../wiki-data.js";
import { patchTags, readTags } from "../../domain/tags.js";
import { isPluginApiError } from "@kaneo/plugin-sdk/web";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import { MAX_TITLE_LENGTH, type WikiPage } from "../../contracts.js";
import type { SyncInput, SyncOpen, SyncPeer, SyncResult } from "../../sync.js";

export function encode(bytes: Uint8Array) {
  let text = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    text += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(text);
}
export function decode(value: string) {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
}

type Status = "saved" | "pending" | "saving" | "offline" | "stale" | "denied" | "invalid";
type LabelDraft = {
  base: string;
  source: string;
  colors: LabelValue[];
};
type Snapshot = {
  labelConflict?: "refreshing" | "ready" | "denied" | "selection";
  labels?: LabelDraft;
  page: WikiPage;
  status: Status;
  title: string;
  titleConflict: boolean;
  dirty: boolean;
  peers: SyncPeer[];
};
type Exchange = (input: SyncInput) => Promise<SyncResult>;
const remote = Symbol("remote");
export const validTitle = (title: string) => !!title.trim() && Array.from(title.trim()).length <= MAX_TITLE_LENGTH;

export type Recovery = {
  labelConflict?: Snapshot["labelConflict"];
  labels?: LabelDraft;
  open: SyncOpen;
  title: string;
  conflict: boolean;
  titleInFlight: boolean;
};
const pending = new Map<string, Recovery>();
export const getPendingSession = (key: string) => pending.get(key);
export function discardPendingSession(key: string, draft: Recovery) {
  if (pending.get(key) === draft) pending.delete(key);
}
export const hasPendingSession = (key: string) => pending.has(key);

export class LiveSession {
  readonly doc = new Y.Doc();
  readonly awareness: Awareness;
  private state: Snapshot;
  private seenVector: Uint8Array;
  private listeners = new Set<() => void>();
  private changes = 0;
  private titleInFlight = false;
  private discarded = false;
  private sent = 0;
  private inFlight?: Promise<void>;
  private scheduledAt = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private active = false;
  private closed = false;
  private failures = 0;
  private names = new Map<string, string>();
  private memberLabel = "";
  private lastPresence = "";
  private lastSeen = 0;
  constructor(
    private opened: SyncOpen,
    private post: Exchange,
    private publish: (page: WikiPage) => void,
  ) {
    Y.applyUpdate(this.doc, decode(opened.update), remote);
    this.seenVector = decode(opened.vector);
    this.state = {
      page: opened.page,
      status: "saved",
      title: opened.page.title,
      titleConflict: false,
      dirty: false,
      peers: [],
    };
    this.awareness = new Awareness(this.doc);
    this.doc.on("update", (_delta: Uint8Array, origin: unknown) => {
      if (origin === remote || this.closed) return;
      this.changes++;
      this.changed();
    });
    this.awareness.on("change", (_event: unknown, origin: unknown) => {
      if (origin === "local" && !this.state.dirty && !this.inFlight) this.schedule(160);
    });
  }
  // Preserve unsent state across host remounts. Never store private content in browser storage.
  retain(key: string) {
    if (this.closed || this.discarded || (!this.state.dirty && !this.state.labels)) return;
    pending.set(key, {
      labels: this.state.labels,
      labelConflict: this.state.labelConflict,
      open: {
        generation: this.opened.generation,
        page: this.state.page,
        update: encode(Y.encodeStateAsUpdate(this.doc)),
        vector: encode(this.seenVector),
      },
      title: this.state.title,
      conflict: this.state.titleConflict,
      titleInFlight: this.titleInFlight,
    });
  }
  discard() {
    this.discarded = true;
    this.stop();
  }
  static resume(key: string, open: SyncOpen, post: Exchange, publish: (page: WikiPage) => void) {
    const draft = pending.get(key);
    if (!draft) return new LiveSession(open, post, publish);
    const session = new LiveSession(draft.open, post, publish);
    pending.delete(key);
    session.changes++;
    const stale = open.generation !== draft.open.generation;
    if (!stale) Y.applyUpdate(session.doc, decode(open.update), remote);
    const edited = draft.titleInFlight || draft.title.trim() !== draft.open.page.title;
    session.notify({
      labels: draft.labels,
      labelConflict: draft.labelConflict === "refreshing" ? "ready" : draft.labelConflict,
      page: stale ? draft.open.page : open.page,
      status: stale ? "stale" : "pending",
      title: edited || stale ? draft.title : open.page.title,
      titleConflict:
        edited &&
        (draft.conflict || (open.page.title !== draft.open.page.title && draft.title.trim() !== open.page.title)),
    });
    return session;
  }
  setLabels = (labels: LabelDraft) =>
    this.notify({
      labels,
      ...(this.state.labelConflict === "selection" && {
        labelConflict: undefined,
      }),
      status: this.state.status === "saving" ? "pending" : this.state.status,
    });
  resolveLabels(keep: boolean) {
    const { labels, page, labelConflict } = this.state;
    if (!labels || !labelConflict || labelConflict === "refreshing" || this.blocked()) return;
    this.notify({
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
      status: this.state.status === "pending" && !this.state.dirty ? "saved" : this.state.status,
    });
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private notify(patch: Partial<Snapshot>) {
    const next = { ...this.state, ...patch };
    next.dirty = this.titleInFlight || this.sent !== this.changes || next.title.trim() !== next.page.title;
    if (!next.dirty) next.titleConflict = false;
    if (next.labels && next.status === "saved") next.status = "pending";
    if (Object.keys(next).every((key) => next[key as keyof Snapshot] === this.state[key as keyof Snapshot])) return;
    this.state = next;
    for (const listener of this.listeners) listener();
  }
  private changed() {
    if (this.blocked()) {
      this.notify({});
      return;
    }
    this.notify({
      status:
        this.state.status === "offline"
          ? "offline"
          : this.state.dirty || this.sent !== this.changes
            ? "pending"
            : "saved",
    });
    if (!this.inFlight) this.schedule(400);
  }
  setTitle(title: string) {
    this.notify({ title });
    this.changed();
  }
  resolveTitle(keep: boolean) {
    this.notify({
      title: keep ? this.state.title : this.state.page.title,
      titleConflict: false,
    });
    this.changed();
  }
  setNames(names: Map<string, string>, memberLabel: string) {
    this.memberLabel = memberLabel;
    this.names = names;
    this.updatePresence(this.state.peers, true);
  }
  private updatePresence(peers: SyncPeer[], force = false) {
    // The route returns a complete room roster, not opaque user-provided awareness packets.
    const snap = JSON.stringify(peers);
    if (!force && snap === this.lastPresence) return;
    this.lastPresence = snap;
    const states = this.awareness.getStates();
    const previous = new Set(states.keys());
    previous.delete(this.doc.clientID);
    const added: number[] = [],
      updated: number[] = [];
    for (const peer of peers) {
      if (peer.clientId === this.doc.clientID) continue;
      if (previous.delete(peer.clientId)) updated.push(peer.clientId);
      else added.push(peer.clientId);
      states.set(peer.clientId, {
        cursor: peer.cursor,
        user: {
          clientId: peer.clientId,
          name: this.names.get(peer.userId) || this.memberLabel,
          color: peer.color,
        },
      });
    }
    const removed = [...previous];
    for (const id of removed) states.delete(id);
    this.awareness.emit("change", [{ added, updated, removed }, remote]);
    this.awareness.emit("update", [{ added, updated, removed }, remote]);
    this.notify({ peers });
  }
  private blocked() {
    return this.closed || this.discarded || ["stale", "denied", "invalid"].includes(this.state.status);
  }
  private schedule(delay: number) {
    if (!this.active || this.blocked()) return;
    const at = Date.now() + delay;
    if (this.scheduledAt && this.scheduledAt <= at) return;
    this.scheduledAt = at;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), delay);
  }
  start() {
    this.active = true;
    this.schedule(0);
  }
  stop() {
    this.active = false;
    this.scheduledAt = 0;
    clearTimeout(this.timer);
  }
  private input(): SyncInput {
    return {
      generation: this.opened.generation,
      revision: this.state.page.revision,
      vector: encode(Y.encodeStateVector(this.doc)),
      presence: {
        clientId: this.doc.clientID,
        cursor: this.awareness.getLocalState()?.cursor ?? null,
      },
    };
  }
  sync(commitLabels = false) {
    if (this.inFlight) return this.inFlight;
    if (this.blocked()) return Promise.resolve();
    clearTimeout(this.timer);
    this.scheduledAt = 0;
    this.inFlight = this.exchange(commitLabels).finally(() => {
      this.inFlight = undefined;
      this.schedule(
        this.failures
          ? Math.min(15000, 600 * 2 ** this.failures)
          : this.sent !== this.changes
            ? 350
            : globalThis.document?.hidden
              ? 5000
              : this.state.peers.length
                ? 550
                : 1200,
      );
    });
    return this.inFlight;
  }
  private async exchange(commitLabels: boolean) {
    const { page, title, titleConflict } = this.state;
    const version = this.changes;
    const input = this.input();
    const draft = commitLabels && !this.state.labelConflict ? this.state.labels : undefined;
    if (draft)
      input.labels = {
        base: draft.base,
        colors: draft.colors,
        names: readTags(draft.source),
      };
    if (version !== this.sent) input.update = encode(Y.encodeStateAsUpdate(this.doc, this.seenVector));
    if (!titleConflict && title.trim() !== page.title && validTitle(title))
      input.title = { expected: page.title, value: title.trim() };
    this.titleInFlight = !!input.title;
    if ((input.update || input.title || input.labels) && this.state.status !== "offline")
      this.notify({
        status: this.state.labels && !draft ? "pending" : "saving",
      });
    try {
      const result = await this.post(input);
      this.titleInFlight = false;
      if (this.closed) return;
      if (result.generation !== this.opened.generation) {
        this.notify({ status: "stale" });
        return;
      }
      if (result.update) Y.applyUpdate(this.doc, decode(result.update), remote);
      this.seenVector = decode(result.vector);
      this.sent = version;
      this.lastSeen = Date.now();
      this.failures = 0;
      const next = result.page ?? page;
      const local = this.state.title;
      const untouched = local === title && (!!input.title || title.trim() === page.title);
      const nextTitle = untouched && next.title !== local.trim() ? next.title : local;
      const conflict =
        this.state.titleConflict ||
        (!input.title && !untouched && next.title !== page.title && nextTitle !== next.title);
      this.notify({
        page: next,
        ...(draft && {
          labels:
            this.state.labels && draft !== this.state.labels
              ? {
                  ...this.state.labels,
                  base: splitWikiSource(next.content).prefix,
                }
              : undefined,
        }),
        ...(this.state.labelConflict === "refreshing" && {
          labelConflict: "ready",
        }),
        title: nextTitle,
        titleConflict: conflict,
        status: version === this.changes && nextTitle.trim() === next.title ? "saved" : "pending",
      });
      this.updatePresence(result.peers);
      if (result.page) this.publish(next);
    } catch (error) {
      if (this.closed || this.discarded) return;
      this.titleInFlight = false;
      const code = isPluginApiError(error) ? error.status : 0;
      if (code === 409 && error instanceof Error && error.message.includes("wiki_title_conflict")) {
        this.notify({ status: "pending", titleConflict: true });
        return;
      }
      if (draft && labelSelectionChanged(error)) {
        this.notify({
          status: "pending",
          labelConflict: draft === this.state.labels ? "selection" : undefined,
        });
        await this.exchange(false);
        return;
      }
      if (
        draft &&
        (code === 403 || (code === 409 && error instanceof Error && error.message.includes("wiki_label_conflict")))
      ) {
        this.notify({
          status: "pending",
          labelConflict: code === 403 ? "denied" : "refreshing",
        });
        await this.exchange(false);
        return;
      }
      if (code === 409) this.notify({ status: "stale" });
      else if ([401, 403, 404].includes(code)) this.notify({ status: "denied" });
      else if ([400, 413, 422].includes(code)) this.notify({ status: "invalid" });
      else {
        this.failures++;
        this.notify({ status: "offline" });
        if (Date.now() - this.lastSeen > 20_000) this.updatePresence([]);
      }
    }
  }
  flush = async (commitLabels = true) => {
    if (this.inFlight) await this.inFlight;
    if (!this.blocked()) await this.sync(commitLabels);
    if (this.state.dirty || this.state.labels || this.state.status !== "saved")
      throw new Error("Save pending edits before continuing.");
    return this.state.page;
  };
  retry = () => {
    if (this.state.status === "invalid") this.notify({ status: "pending" });
    void this.sync();
  };
  destroy() {
    if (this.closed) return;
    this.stop();
    this.closed = true;
    this.listeners.clear();
    this.doc.destroy();
  }
  leave() {
    this.stop();
    if (!this.blocked()) {
      const input = this.input();
      input.presence = {
        clientId: this.doc.clientID,
        cursor: null,
        leave: true,
      };
      void this.post(input).catch(() => {});
    }
    this.destroy();
  }
}
