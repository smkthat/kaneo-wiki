import { z } from "zod";
import { fromMarkdown } from "mdast-util-from-markdown";

const scopeId = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/);
const timestamp = z.iso.datetime();
const body = {
  title: z.string(),
  content: z.string(),
  revision: z.number().int().positive(),
  author_id: scopeId.nullable(),
};
const pageSchema = z.object({
  ...body,
  id: scopeId,
  workspace_id: scopeId,
  project_id: scopeId.nullable(),
  parent_id: scopeId.nullable(),
  position: z.number().int().nonnegative(),
  updated_at: timestamp,
  deleted_at: timestamp.nullable(),
  deletion_group_id: scopeId.nullable(),
});
const snapshotSchema = z.object({
  format: z.literal(1),
  pages: z.array(pageSchema),
  revisions: z.array(z.object({ ...body, page_id: scopeId, created_at: timestamp })),
  links: z.array(z.object({ page_id: scopeId, task_id: scopeId })),
  assets: z.array(
    z.object({
      id: scopeId,
      page_id: scopeId,
      published_object_key: z.string().min(1),
      filename: z.string(),
      mime_type: z.string(),
      size: z.number().int().nonnegative(),
    }),
  ),
});
const manifestSchema = z.object({
  projects: z.array(z.object({ workspaceId: scopeId, projectId: scopeId })),
  tasks: z.array(z.object({ id: scopeId, projectId: scopeId })),
});

export function planImport(rawSnapshot, rawManifest) {
  const snapshot = snapshotSchema.parse(rawSnapshot);
  const manifest = manifestSchema.parse(rawManifest);
  const projects = new Set(manifest.projects.map((p) => JSON.stringify([p.workspaceId, p.projectId])));
  const tasks = new Set(manifest.tasks.map((t) => JSON.stringify([t.projectId, t.id])));
  const pages = new Map();
  const skipped = { workspacePages: [], missingProjects: [], detachedParents: [], taskLinks: [], assets: [] };
  const addIssue = (list, value) => skipped[list].push(value);
  const ids = new Set();
  for (const page of snapshot.pages) {
    if (ids.has(page.id)) throw new Error(`Duplicate page ID ${page.id}`);
    ids.add(page.id);
    if (!page.project_id) {
      addIssue("workspacePages", page.id);
      continue;
    }
    if (!projects.has(JSON.stringify([page.workspace_id, page.project_id]))) {
      addIssue("missingProjects", page.id);
      continue;
    }
    pages.set(page.id, { ...page, deletion_root_id: null });
  }
  const ordered = [];
  const visited = new Set();
  const visiting = new Set();
  function order(page) {
    if (visited.has(page.id)) return;
    if (visiting.has(page.id)) throw new Error(`Cycle in the Wiki tree near ${page.id}`);
    visiting.add(page.id);
    const parent = pages.get(page.parent_id);
    if (page.parent_id) {
      if (!parent || parent.workspace_id !== page.workspace_id || parent.project_id !== page.project_id) {
        addIssue("detachedParents", page.id);
        page.parent_id = null;
      } else order(parent);
    }
    if (page.deleted_at) {
      page.deletion_root_id =
        page.deletion_group_id && parent?.deletion_group_id === page.deletion_group_id && page.parent_id
          ? (parent.deletion_root_id ?? page.id)
          : page.id;
    }
    visiting.delete(page.id);
    visited.add(page.id);
    ordered.push(page);
  }
  for (const page of pages.values()) order(page);
  const scope = (p) => ({ workspace_id: p.workspace_id, project_id: p.project_id });
  const revisions = snapshot.revisions.flatMap((revision) => {
    const page = pages.get(revision.page_id);
    if (!page) return [];
    if (
      revision.revision > page.revision ||
      (revision.revision === page.revision && (revision.title !== page.title || revision.content !== page.content))
    ) {
      throw new Error(`Inconsistent revision history for page ${page.id}`);
    }
    return [{ ...scope(page), ...revision }];
  });
  const links = snapshot.links.flatMap((link) => {
    const page = pages.get(link.page_id);
    if (!page) return [];
    if (!tasks.has(JSON.stringify([page.project_id, link.task_id]))) {
      addIssue("taskLinks", { pageId: page.id, taskId: link.task_id });
      return [];
    }
    return [{ ...scope(page), ...link }];
  });
  const assets = snapshot.assets.flatMap((asset) => {
    const page = pages.get(asset.page_id);
    return page ? [{ ...scope(page), ...asset }] : [];
  });
  skipped.assets = snapshot.assets
    .filter((asset) => !pages.has(asset.page_id))
    .map(({ id, page_id }) => ({ id, pageId: page_id }));
  const legacyMarkup = new Set();
  for (const row of [...ordered, ...revisions]) {
    const pending = [fromMarkdown(row.content)];
    while (pending.length) {
      const node = pending.pop();
      if (node.type === "html") {
        legacyMarkup.add("page_id" in row ? row.page_id : row.id);
        break;
      }
      if ("children" in node) pending.push(...node.children);
    }
  }
  return { pages: ordered, revisions, links, assets, skipped, reviewLegacyMarkup: [...legacyMarkup] };
}
