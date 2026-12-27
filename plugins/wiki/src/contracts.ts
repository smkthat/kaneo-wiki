import type { Asset } from "./domain/assets.js";

export type PageSummary = {
  id: string;
  parentId: string | null;
  title: string;
  position: number;
  revision: number;
  updatedAt: string;
  deletedAt: string | null;
};

export type WikiPage = PageSummary & {
  content: string;
  authorId: string | null;
};

export type RevisionMaterials = {
  assets: Asset[];
  taskIds: string[];
  unavailableTasks: number;
  documents: DocumentLink[];
};

export type Revision = {
  originalContent?: string;
  convertedFrom?: number;
  missingTags?: boolean;
  restoredFrom: number | null;
  materials: RevisionMaterials | null;
  revision: number;
  title: string;
  content: string;
  authorId: string | null;
  createdAt: string;
};

export type ProjectRef = {
  id: string;
  name: string;
  workspaceId: string;
  slug?: string;
};
export type TaskRef = { id: string; title: string };
export type ProjectAccess = { canWrite: boolean; canRestore: boolean };

export { MAX_TITLE_LENGTH, MAX_CONTENT_LENGTH } from "./domain/limits.js";

export function projectPath(projectId: string) {
  return `/projects/${encodeURIComponent(projectId)}`;
}

export function pagePath(projectId: string, pageId: string) {
  return `${projectPath(projectId)}/pages/${encodeURIComponent(pageId)}`;
}

export type DocumentTarget = {
  projectId: string;
  pageId: string;
  updatedAt: string;
  labels: { id: string; name: string; color: string }[];
};
export type DocumentLink = {
  id: string;
  title: string;
  url: string;
  target?: DocumentTarget;
};
