import type { PluginEnv } from "@kaneo/plugin-sdk/server";
import type { MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { MAX_CONTENT_LENGTH, MAX_TITLE_LENGTH } from "../../contracts.js";

// Kaneo's project and task guards read JSON even for path-based lookups.
// Bound the stream before those guards. Content-Length alone is insufficient.
export function boundedBody(maxBytes: number, timeoutMs = 15_000): MiddlewareHandler<PluginEnv> {
  return async (c, next) => {
    const { body } = c.req.raw;
    if (!body) return next();
    if (Number(c.req.header("content-length")) > maxBytes) {
      void body.cancel().catch(() => {});
      throw new HTTPException(413);
    }

    const reader = body.getReader();
    let timedOut = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      void reader.cancel().catch(() => {});
    }, timeoutMs);
    try {
      // Grow one buffer so tiny requests and fragmented streams stay cheap.
      let bytes = new Uint8Array(0);
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (timedOut) throw new HTTPException(408);
        if (done) break;
        const end = size + value.byteLength;
        if (end > maxBytes) {
          void reader.cancel().catch(() => {});
          throw new HTTPException(413);
        }
        if (end > bytes.length) {
          const capacity = Math.max(end, bytes.length * 2);
          const grown = new Uint8Array(Math.min(capacity, maxBytes));
          grown.set(bytes);
          bytes = grown;
        }
        bytes.set(value, size);
        size = end;
      }
      const headers = new Headers(c.req.raw.headers);
      headers.set("content-length", String(size));
      headers.delete("transfer-encoding");
      c.req.raw = new Request(c.req.raw, {
        method: c.req.raw.method,
        body: bytes.subarray(0, size),
        headers,
      });
    } finally {
      clearTimeout(timeout);
      reader.releaseLock();
    }
    return next();
  };
}

export const controlBody = boundedBody(4096);
// JSON may encode each code point as two escaped UTF-16 code units.
export const documentBody = boundedBody(12 * (MAX_TITLE_LENGTH + MAX_CONTENT_LENGTH) + 4096);
