/** Track short-lived peer selections outside page history. */
import type { SyncInput, SyncPeer } from "../../sync.js";

const colors = ["#2563eb", "#be185d", "#0f766e", "#9333ea", "#c2410c", "#047857", "#4f46e5", "#b91c1c"] as const;
const timeout = 20_000;

type Entry = { peer: SyncPeer; expires: number };

/** Keep presence in one plugin process and discard idle or reset rooms. */
export function createPresence() {
  const rooms = new Map<string, Map<number, Entry>>();
  let nextSweep = 0;
  return function exchange(generation: string, userId: string, presence?: SyncInput["presence"]) {
    const now = Date.now();
    if (now >= nextSweep) {
      for (const [key, room] of rooms) {
        for (const [client, entry] of room) if (entry.expires <= now) room.delete(client);
        if (!room.size) rooms.delete(key);
      }
      nextSweep = now + 5_000;
    }
    const room = rooms.get(generation) ?? new Map<number, Entry>();
    if (presence) {
      const { clientId, cursor, leave } = presence;
      const entry = room.get(clientId);
      if (!entry || entry.expires <= now || entry.peer.userId === userId) {
        if (leave) room.delete(clientId);
        else if ((entry || room.size < 64) && (rooms.has(generation) || rooms.size < 512)) {
          room.set(clientId, {
            peer: {
              userId,
              clientId,
              cursor,
              color: colors[clientId % colors.length] ?? colors[0],
            },
            expires: now + timeout,
          });
          rooms.set(generation, room);
        }
      }
    }
    return [...room.values()]
      .filter((entry) => entry.expires > now && entry.peer.clientId !== presence?.clientId)
      .map((entry) => entry.peer);
  };
}
