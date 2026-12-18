import { createHash, randomUUID } from "node:crypto";
import { transformWikiLinks } from "./wiki-links.mjs";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

function storage(prefix) {
  const bucket = process.env[`${prefix}_BUCKET`];
  const endpoint = process.env[`${prefix}_ENDPOINT`];
  const accessKeyId = process.env[`${prefix}_ACCESS_KEY_ID`];
  const secretAccessKey = process.env[`${prefix}_SECRET_ACCESS_KEY`];
  if (!bucket || !accessKeyId || !secretAccessKey)
    throw new Error(`Specify ${prefix}_BUCKET and dedicated credentials`);
  return {
    bucket,
    endpoint,
    client: new S3Client({
      endpoint,
      region: process.env[`${prefix}_REGION`] || "us-east-1",
      forcePathStyle: Boolean(endpoint),
      credentials: { accessKeyId, secretAccessKey },
      maxAttempts: 1,
    }),
  };
}

const MAX_BYTES = 25 * 1024 * 1024;
async function readObject({ client, bucket }, key, size) {
  if (size > MAX_BYTES) throw new Error("The attachment exceeds the 25 MiB import limit");
  const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), {
    abortSignal: AbortSignal.timeout(30_000),
  });
  const chunks = [];
  let length = 0;
  for await (const chunk of response.Body) {
    length += chunk.byteLength;
    if (length > size) throw new Error("The object is larger than the size in the snapshot");
    chunks.push(chunk);
  }
  if (length !== size) throw new Error("The object size differs from the snapshot");
  return Buffer.concat(chunks);
}
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

export async function importObjects(client, plan) {
  if (!plan.assets.length) return { rows: [], candidates: [] };
  const from = storage("LEGACY_WIKI_S3"),
    to = storage("WIKI_S3");
  if (from.bucket === to.bucket && from.endpoint === to.endpoint)
    throw new Error("The target Wiki bucket must be separate from the source bucket");
  const pages = new Map(plan.pages.map((p) => [p.id, p]));
  try {
    const results = [];
    const candidates = [];
    for (const asset of plan.assets) {
      const { id, workspace_id, project_id, page_id, filename, mime_type, size } = asset;
      const prefix = process.env.WIKI_S3_PREFIX || "wiki";
      if (
        !/^[a-zA-Z0-9._/-]+$/.test(prefix) ||
        prefix.split("/").some((part) => !part || part === "." || part === "..")
      ) {
        throw new Error("Set WIKI_S3_PREFIX to a relative prefix");
      }
      const existing = await client.query(
        `SELECT object_key, created_at FROM wiki_asset
        WHERE workspace_id=$1 AND project_id=$2 AND page_id=$3 AND id=$4 AND status='ready'`,
        [workspace_id, project_id, page_id, id],
      );
      const published = existing.rows[0];
      const object_key =
        published?.object_key ??
        `${prefix}/import/${[workspace_id, project_id, page_id, randomUUID()].map(encodeURIComponent).join("/")}`;
      const source = await readObject(from, asset.published_object_key, size);
      const checksum = digest(source);
      if (!published) {
        // Retry uses a new candidate. An earlier cleanup owner may still be deleting its key.
        await client.query(
          "INSERT INTO wiki_object_cleanup (object_key,due_at,attempts) VALUES ($1,now()+interval '1 day',0)",
          [object_key],
        );
        await to.client.send(
          new PutObjectCommand({
            Bucket: to.bucket,
            Key: object_key,
            Body: source,
            ContentType: mime_type,
            IfNoneMatch: "*",
          }),
          { abortSignal: AbortSignal.timeout(30_000) },
        );
      }
      if (digest(await readObject(to, object_key, size)) !== checksum)
        throw new Error(`Checksum mismatch for attachment ${id}`);
      if (!published) candidates.push(object_key);
      results.push({
        id,
        workspace_id,
        project_id,
        page_id,
        filename,
        mime_type,
        size,
        object_key,
        status: "ready",
        linked: true,
        created_at: published?.created_at ?? pages.get(page_id).updated_at,
      });
    }
    return { rows: results, candidates };
  } finally {
    from.client.destroy();
    to.client.destroy();
  }
}

export function rewriteAssetLinks(plan, assets, splitWikiSource, legacyOrigin = process.env.LEGACY_WIKI_ORIGIN) {
  const byPage = new Map();
  for (const asset of assets) {
    if (!byPage.has(asset.page_id)) byPage.set(asset.page_id, new Map());
    const path = `/api/plugins/wiki/projects/${encodeURIComponent(asset.project_id)}/pages/${encodeURIComponent(asset.page_id)}/assets/${encodeURIComponent(asset.id)}/download`;
    byPage.get(asset.page_id).set(asset.id, path);
  }
  const mappedPages = new Map(plan.pages.map((page) => [page.id, page]));
  const origin = legacyOrigin ? new URL(legacyOrigin).origin : undefined;
  for (const value of [...plan.pages, ...plan.revisions]) {
    const paths = byPage.get(value.page_id ?? value.id);
    const { prefix, body } = splitWikiSource(value.content);
    value.content =
      prefix +
      transformWikiLinks(body, (href) => {
        let url;
        try {
          url = new URL(href, "http://legacy-wiki.invalid");
        } catch {
          return null;
        }
        if (href.startsWith("//") || (!href.startsWith("/") && url.origin !== origin)) return null;
        const asset = /^\/api\/wiki\/assets\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
        if (asset) return paths?.get(asset[1]) ?? null;
        const link = /^\/dashboard\/workspace\/([A-Za-z0-9_-]+)\/wiki\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
        const target = link && mappedPages.get(link[2]);
        if (!target || target.workspace_id !== link[1]) return null;
        const hash = new URLSearchParams({ project: target.project_id, page: target.id });
        return `/dashboard/workspace/${encodeURIComponent(target.workspace_id)}/plugin/wiki/docs#${hash}`;
      });
  }
}
