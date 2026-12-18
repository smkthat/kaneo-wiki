import type { PageSummary } from "../../contracts.js";

export type PageNode = { page: PageSummary; children: PageNode[] };

export function pageForest(pages: PageSummary[]): PageNode[] {
  const nodes = new Map(
    pages
      .slice()
      .sort((left, right) => left.position - right.position)
      .map((page) => [page.id, { page, children: [] } as PageNode]),
  );
  const roots: PageNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.page.parentId && nodes.get(node.page.parentId);
    (parent ? parent.children : roots).push(node);
  }
  return roots;
}

export function branchIds(root: PageNode): Set<string> {
  const found = new Set<string>();
  const pending = [root];
  while (pending.length > 0) {
    const node = pending.pop();
    if (node && !found.has(node.page.id)) {
      found.add(node.page.id);
      pending.push(...node.children);
    }
  }
  return found;
}

export function pageAncestors(pages: PageSummary[], page: PageSummary) {
  const lookup = new Map(pages.map((item) => [item.id, item]));
  const ancestors: PageSummary[] = [];
  let parentId = page.parentId;
  while (parentId) {
    const parent = lookup.get(parentId);
    if (!parent || ancestors.includes(parent)) break;
    ancestors.unshift(parent);
    parentId = parent.parentId;
  }
  return ancestors;
}

export function expandableIds(nodes: PageNode[]): Set<string> {
  const ids = new Set<string>();
  const pending = [...nodes];
  while (pending.length) {
    const node = pending.pop();
    if (node?.children.length) {
      ids.add(node.page.id);
      pending.push(...node.children);
    }
  }
  return ids;
}
