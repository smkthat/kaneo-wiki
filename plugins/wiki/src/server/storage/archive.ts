/** Export a consistent snapshot of Wiki content and authorized assets. */
import { splitWikiSource } from "../../domain/source-body.js";
import type { Readable } from "node:stream";
import { HTTPException } from "hono/http-exception";
import type { Pool } from "pg";
import yazl from "yazl";
import { parseWikiLinks, transformWikiLinks } from "../../../scripts/wiki-links.mjs";
import type { DocumentLink } from "../../contracts.js";
import { assetPath, maxUploadBytes, type StoredAsset } from "../../domain/assets.js";
import { relatedDocumentsMarkdown } from "../../domain/document-links.js";
import { missing, requirePage, type Scope, scopeArgs, transaction, unavailable } from "../store/db.js";
import type { Objects } from "./objects.js";

const maxPages = 1200;
const maxBytes = 32 * 1024 * 1024;
const maxAssets = 256;
const tooLarge = () =>
  new HTTPException(413, {
    message: "Wiki export exceeds the pilot archive limit",
  });
type SnapshotPage = {
  id: string;
  title: string;
  parent_id: string | null;
  revision: number;
  content: string;
};

/** Enforce export budgets inside the transaction before loading attachments and links. */
async function snapshot(pool: Pool, scope: Scope, pageId?: string) {
  return transaction(pool, scope, async (db) => {
    const where = "workspace_id=$1 AND project_id=$2 AND deleted_at IS NULL AND ($3::text IS NULL OR id=$3)";
    const args = [...scopeArgs(scope), pageId ?? null];
    const budget = await db.query(
      `SELECT count(*)::int AS count, COALESCE(sum(octet_length(content)+octet_length(title)),0)::bigint AS bytes
      FROM (SELECT content,title FROM wiki_page WHERE ${where} LIMIT $4) bounded`,
      [...args, maxPages + 1],
    );
    if (budget.rows[0].count > maxPages || Number(budget.rows[0].bytes) > maxBytes) throw tooLarge();
    if (pageId && !budget.rows[0].count) throw missing();
    const pages = (
      await db.query<SnapshotPage>(
        `SELECT id,title,parent_id,revision,content FROM wiki_page WHERE ${where} ORDER BY id`,
        args,
      )
    ).rows.map(({ content, ...page }) => ({
      ...page,
      ...splitWikiSource(content),
    }));
    const refs = new Map<string, { pageId: string; id: string }>();
    const linksByPage = new Map<string, ReturnType<typeof parseWikiLinks>>();
    for (const page of pages) {
      const links = parseWikiLinks(page.body);
      linksByPage.set(page.id, links);
      for (const link of links) {
        const id = ownedAssetId(link.href, scope.projectId, page.id);
        if (id)
          refs.set(assetPath(scope.projectId, page.id, id), {
            pageId: page.id,
            id,
          });
      }
    }
    if (refs.size > maxAssets) throw tooLarge();
    const wanted = [...refs.values()];
    const assets = (
      await db.query<StoredAsset>(
        `SELECT a.id,a.page_id AS "pageId",a.filename,
      a.mime_type AS "mimeType",a.size,a.object_key AS "objectKey" FROM wiki_asset a
      JOIN unnest($3::text[],$4::text[]) r(page_id,id) ON (a.page_id,a.id)=(r.page_id,r.id)
      WHERE a.workspace_id=$1 AND a.project_id=$2 AND a.status='ready' AND a.linked`,
        [...scopeArgs(scope), wanted.map((r) => r.pageId), wanted.map((r) => r.id)],
      )
    ).rows;
    const bytes = assets.reduce((n, a) => n + (a.size <= maxUploadBytes ? a.size : 0), Number(budget.rows[0].bytes));
    if (bytes > maxBytes) throw tooLarge();
    const linkBudget = (
      await db.query<{ bytes: string }>(
        `SELECT COALESCE(sum(octet_length(l.title)+octet_length(l.url)+200),0)::bigint AS bytes
   FROM wiki_document_link l WHERE l.workspace_id=$1 AND l.project_id=$2 AND l.page_id=ANY($3::text[])`,
        [...scopeArgs(scope), pages.map((page) => page.id)],
      )
    ).rows[0];
    if (!linkBudget) throw unavailable();
    if (bytes + Number(linkBudget.bytes) > maxBytes) throw tooLarge();

    const documentLinks = (
      await db.query<DocumentLink & { pageId: string }>(
        `SELECT l.id,l.title,l.url,l.page_id AS "pageId" FROM wiki_document_link l
    JOIN wiki_page p ON (p.workspace_id,p.project_id,p.id)=(l.workspace_id,l.project_id,l.page_id)
    WHERE l.workspace_id=$1 AND l.project_id=$2 AND p.deleted_at IS NULL AND l.page_id=ANY($3::text[])
    ORDER BY l.created_at,l.id`,
        [...scopeArgs(scope), pages.map((page) => page.id)],
      )
    ).rows;
    if (bytes + Buffer.byteLength(JSON.stringify(documentLinks)) > maxBytes) throw tooLarge();
    return { pages, assets, refs, linksByPage, documentLinks };
  });
}

async function snapshotAttachments(pool: Pool, scope: Scope, pageId: string) {
  return transaction(pool, scope, async (db) => {
    const page = await requirePage(db, scope, pageId);
    const assets = (
      await db.query<StoredAsset>(
        `SELECT a.id,a.page_id AS "pageId",a.filename,a.mime_type AS "mimeType",a.size,a.object_key AS "objectKey"
   FROM wiki_asset a WHERE a.workspace_id=$1 AND a.project_id=$2 AND a.page_id=$3 AND a.status='ready' AND a.linked
   ORDER BY a.created_at,a.id LIMIT $4`,
        [...scopeArgs(scope), pageId, maxAssets + 1],
      )
    ).rows;
    if (
      assets.length > maxAssets ||
      assets.reduce((sum, asset) => sum + (asset.size <= maxUploadBytes ? asset.size : 0), 0) > maxBytes
    )
      throw tooLarge();
    if (!assets.length) throw new HTTPException(400, { message: "Page has no attachments" });
    return {
      pages: [
        {
          id: page.id,
          title: page.title,
          parent_id: page.parentId,
          revision: page.revision,
          prefix: "",
          body: "",
        },
      ],
      assets,
      refs: new Map(assets.map((asset) => [assetPath(scope.projectId, pageId, asset.id), { pageId, id: asset.id }])),
      linksByPage: new Map<string, ReturnType<typeof parseWikiLinks>>(),
      documentLinks: [] as (DocumentLink & { pageId: string })[],
    };
  });
}

/** Recognize a legacy reference or a canonical download path for this page. */
function ownedAssetId(href: string, projectId: string, pageId: string) {
  // Absolute legacy links may only name the configured Kaneo instance.
  let path = href;
  if (!href.startsWith("/")) {
    try {
      const url = new URL(href);
      const origins = [process.env.KANEO_API_URL, process.env.KANEO_CLIENT_URL].filter(Boolean);
      if (
        !origins.some((base) => new URL(base as string).origin === url.origin) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        return null;
      path = url.pathname;
    } catch {
      return null;
    }
  }
  const legacy = /^\/api\/wiki\/assets\/([A-Za-z0-9._-]+)\/?$/.exec(path);
  if (legacy?.[1]) return legacy[1];
  const match = /^\/api\/plugins\/wiki\/projects\/[^/]+\/pages\/[^/]+\/assets\/([^/]+)\/download$/.exec(path);
  if (!match?.[1]) return null;
  try {
    const id = decodeURIComponent(match[1]);
    return assetPath(projectId, pageId, id) === path ? id : null;
  } catch {
    return null;
  }
}
const safeId = (id: string) => Buffer.from(id).toString("base64url");
const archiveFile = (name: string) =>
  name
    .replace(/[^\p{L}\p{N}._-]/gu, "_")
    .replace(/^\.+/, "_")
    .slice(0, 200) || "attachment";

async function finishZip(zip: yazl.ZipFile, signal: AbortSignal) {
  const buffers: Buffer[] = [];
  let size = 0;
  const stream = zip.outputStream as Readable;
  const onAbort = () => stream.destroy(new Error("Wiki export expired"));
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    signal.throwIfAborted();
    zip.end();
    for await (const chunk of stream) {
      const buf = Buffer.from(chunk);
      size += buf.length;
      if (size > maxBytes + 2 * 1024 * 1024) throw tooLarge();
      buffers.push(buf);
    }
    return Buffer.concat(buffers, size);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}

export async function makeExport(
  pool: Pool,
  objects: Objects,
  scope: Scope,
  pageId?: string,
  mode: "page" | "attachments" = "page",
) {
  const signal = AbortSignal.timeout(60000);
  if (mode === "attachments" && !pageId)
    throw new HTTPException(400, {
      message: "Attachments export requires a page",
    });
  const { pages, assets, refs, linksByPage, documentLinks } =
    mode === "attachments" ? await snapshotAttachments(pool, scope, pageId ?? "") : await snapshot(pool, scope, pageId);
  const zip = new yazl.ZipFile();
  const skipped: string[] = [];
  const files = new Map<string, string>();
  const byPath = new Map(assets.map((a) => [assetPath(scope.projectId, a.pageId, a.id), a]));
  // Store entries without deflate to keep CPU and memory bounded on API hosts.
  for (const [path, ref] of refs) {
    signal.throwIfAborted();
    const asset = byPath.get(path);
    if (!asset || asset.size > maxUploadBytes) {
      skipped.push(asset?.filename ?? ref.id);
      continue;
    }
    let bytes: Buffer;
    try {
      bytes = await objects.read(asset.objectKey, asset.size, signal);
    } catch {
      signal.throwIfAborted();
      skipped.push(asset.filename);
      continue;
    }
    const filename = `assets/${safeId(ref.pageId)}/${safeId(ref.id)}/${archiveFile(asset.filename)}`;
    zip.addBuffer(bytes, filename, { compress: false });
    files.set(path, `../${filename.split("/").map(encodeURIComponent).join("/")}`);
  }
  if (mode === "page") {
    for (const page of pages) {
      const { prefix, body } = page;
      const markdown =
        prefix +
        transformWikiLinks(
          body,
          (href) => {
            const id = ownedAssetId(href, scope.projectId, page.id);
            return id ? files.get(assetPath(scope.projectId, page.id, id)) : null;
          },
          { links: linksByPage.get(page.id), attachmentAsMarkdown: true },
        );
      zip.addBuffer(
        Buffer.from(markdown + relatedDocumentsMarkdown(documentLinks.filter((link) => link.pageId === page.id))),
        `pages/${safeId(page.id)}.md`,
        {
          compress: false,
        },
      );
    }
    const manifest = {
      pages: pages.map(({ id, title, parent_id, revision }) => ({
        id,
        title,
        parentId: parent_id,
        revision,
        file: `pages/${safeId(id)}.md`,
        relatedDocuments: documentLinks
          .filter((link) => link.pageId === id)
          .map(({ id, title, url }) => ({ id, title, url })),
      })),
      skipped,
    };
    zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2)), "manifest.json", { compress: false });
  }
  const archive = await finishZip(zip, signal);
  const key = objects.key("exports");
  // A crash between PUT and confirmation leaves the key in durable cleanup.
  await pool.query("INSERT INTO wiki_object_cleanup(object_key,due_at) VALUES($1,now()+interval '10 minutes')", [key]);
  await objects.put(key, archive, "application/zip", signal);
  const settled = await pool.query(
    `UPDATE wiki_object_cleanup SET uncertain=false,due_at=now()+interval '10 minutes'
    WHERE object_key=$1 AND attempts=0 AND due_at>now()`,
    [key],
  );
  if (!settled.rowCount) throw missing();
  const visible = await pool.query(
    "SELECT count(*)::int AS count FROM wiki_page WHERE workspace_id=$1 AND project_id=$2 AND id=ANY($3::text[]) AND deleted_at IS NULL",
    [...scopeArgs(scope), pages.map((p) => p.id)],
  );
  if (visible.rows[0].count !== pages.length) throw missing();
  return {
    url: await objects.sign(key, mode === "attachments" ? "attachments.zip" : "wiki.zip"),
    skipped,
  };
}
