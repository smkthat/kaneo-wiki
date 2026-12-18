import { Awareness } from "y-protocols/awareness";
import type { SyncPeer } from "../../../sync.js";

export const remote = Symbol("remote");
export class LivePresence {
  private names = new Map<string, string>();
  private memberLabel = "";
  private lastPresence = "";

  constructor(private awareness: Awareness) {}
  setNames(names: Map<string, string>, memberLabel: string) {
    this.memberLabel = memberLabel;
    this.names = names;
  }
  update(peers: SyncPeer[], force = false) {
    // The route returns a complete room roster, not opaque user-provided awareness packets.
    const snap = JSON.stringify(peers);
    if (!force && snap === this.lastPresence) return false;
    this.lastPresence = snap;
    const states = this.awareness.getStates();
    const previous = new Set(states.keys());
    previous.delete(this.awareness.clientID);
    const added: number[] = [],
      updated: number[] = [];
    for (const peer of peers) {
      if (peer.clientId === this.awareness.clientID) continue;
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

    return true;
  }
}
