import { randomUUID } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { HTTPException } from "hono/http-exception";
import { maxUploadBytes } from "../../domain/assets.js";

export type StorageOptions = {
  endpoint?: string;
  publicEndpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string;
  forcePathStyle: boolean;
};

export const storageOffline = () => new HTTPException(503, { message: "Wiki object storage unavailable" });

export function createObjects(options: StorageOptions) {
  const { region, endpoint, forcePathStyle, accessKeyId, secretAccessKey, bucket: Bucket } = options;
  const config = {
    region,
    endpoint,
    forcePathStyle,
    credentials: { accessKeyId, secretAccessKey },
    maxAttempts: 1,
  };
  const internal = new S3Client(config);
  const external = options.publicEndpoint ? new S3Client({ ...config, endpoint: options.publicEndpoint }) : internal;
  const prefix = options.prefix.replace(/^\/+|\/+$/g, "");
  return {
    key(kind: "assets" | "exports") {
      return [prefix, kind, randomUUID()].filter(Boolean).join("/");
    },
    async put(Key: string, bytes: Buffer, ContentType: string, signal: AbortSignal) {
      try {
        await internal.send(
          new PutObjectCommand({
            Bucket,
            Key,
            Body: bytes,
            ContentType,
            ContentDisposition: "attachment",
            IfNoneMatch: "*",
          }),
          { abortSignal: signal },
        );
      } catch {
        throw storageOffline();
      }
    },
    async read(Key: string, expected: number, signal: AbortSignal) {
      if (expected > maxUploadBytes) throw storageOffline();
      const reply = await internal.send(new GetObjectCommand({ Bucket, Key }), {
        abortSignal: signal,
      });
      if (!reply.Body) throw storageOffline();
      const reader = reply.Body.transformToWebStream().getReader();
      const chunks: Buffer[] = [];
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > expected) throw storageOffline();
          chunks.push(Buffer.from(value));
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      if (size !== expected) throw storageOffline();
      return Buffer.concat(chunks, size);
    },
    async remove(Key: string) {
      await internal.send(new DeleteObjectCommand({ Bucket, Key }), {
        abortSignal: AbortSignal.timeout(10000),
      });
    },
    async sign(Key: string, filename: string) {
      const encoded = encodeURIComponent(filename).replace(
        /['()*]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
      );
      try {
        return await getSignedUrl(
          external,
          new GetObjectCommand({
            Bucket,
            Key,
            ResponseContentDisposition: `attachment; filename*=UTF-8''${encoded}`,
          }),
          { expiresIn: 120 },
        );
      } catch {
        throw storageOffline();
      }
    },
  };
}

export type Objects = ReturnType<typeof createObjects>;
