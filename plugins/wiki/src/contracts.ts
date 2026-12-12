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

export type Revision = {
	revision: number;
	title: string;
	content: string;
	authorId: string | null;
	createdAt: string;
};

export type ProjectRef = { id: string; name: string; workspaceId: string };
export type TaskRef = { id: string; title: string };
export type ProjectAccess = { canWrite: boolean; canRestore: boolean };

export const MAX_TITLE_LENGTH = 300;
export const MAX_CONTENT_LENGTH = 20_000;

export function projectPath(projectId: string) {
	return `/projects/${encodeURIComponent(projectId)}`;
}

export function pagePath(projectId: string, pageId: string) {
	return `${projectPath(projectId)}/pages/${encodeURIComponent(pageId)}`;
}

export type DocumentLink = { id: string; title: string; url: string };
