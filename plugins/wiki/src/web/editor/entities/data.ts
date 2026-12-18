import type { ApiClient, PluginTask } from "@kaneo/plugin-sdk/web";
import { type PageSummary, pagePath, projectPath, type WikiPage } from "../../../contracts.js";
import { splitWikiSource } from "../../../domain/source-body.js";
import { workspacePath, type WikiScope } from "../../wiki-data.js";
import type { CardLabel, Progress, Recurrence } from "./card-data.js";
import { cardExcerpt, checklistProgress } from "./card-text.js";
import { type EntityKind, type EntityReference, readEntity } from "./schema.js";

export type EntityRecord = EntityReference & {
  title: string;
  key?: string;
  status?: string;
  priority?: string;
  assignee?: string;
  due?: string;
  role?: string;
  email?: string;
  image?: string;
  assigneeId?: string;
  start?: string;
  created?: string;
  excerpt?: string;
  checklist?: Progress;
  descriptionDeferred?: boolean;
  recurrence?: Recurrence;
  subtasks?: Progress;
  labels?: CardLabel[];
  values?: Record<string, string>;
  completed?: boolean;
  columnName?: string;
  updated?: string;
  revision?: number;
  authorId?: string;
  parentId?: string;
  author?: string;
  parent?: string;
  taskCount?: number;
  completion?: number;
};

type EntityApis = { wiki: ApiClient; kaneo: ApiClient };
type LiveTask = Pick<
  PluginTask,
  "id" | "projectId" | "title" | "number" | "status" | "priority" | "dueDate" | "assigneeName"
> &
  Partial<Pick<PluginTask, "description" | "assigneeId" | "startDate">> & {
    workspaceId?: string;
    createdAt?: string;
    descriptionDeferred?: boolean;
    recurrence?: Recurrence | null;
    subtaskCounts?: Progress;
  };

type LiveProject = {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  archivedAt: string | null;
  description?: string | null;
  statistics: { totalTasks: number; completionPercentage: number };
};

type Member = {
  id: string;
  name: string;
  role: string;
  email?: string | null;
  image?: string | null;
};

const pageSize = 24;
const searchLimit = 12;
const clean = (value: string) => value.trim().slice(0, 300);

function pageRecord(page: PageSummary & Partial<WikiPage>): EntityRecord | null {
  return page.deletedAt
    ? null
    : {
        kind: "page",
        id: page.id,
        title: page.title,
        excerpt: page.content ? cardExcerpt(splitWikiSource(page.content).body) : undefined,
        updated: page.updatedAt,
        revision: page.revision,
        authorId: page.authorId ?? undefined,
        parentId: page.parentId ?? undefined,
      };
}

function taskRecord(task: LiveTask, scope: WikiScope, slug?: string): EntityRecord | null {
  if (task.projectId !== scope.projectId || (task.workspaceId !== undefined && task.workspaceId !== scope.workspaceId))
    return null;
  return {
    kind: "task",
    id: task.id,
    title: task.title,
    key: typeof task.number === "number" ? `${slug ?? "#"}${slug ? "-" : ""}${task.number}` : undefined,
    status: task.status,
    priority: task.priority && task.priority !== "no-priority" ? task.priority : undefined,
    assignee: task.assigneeName ?? undefined,
    assigneeId: task.assigneeId ?? undefined,
    start: task.startDate ?? undefined,
    created: task.createdAt,
    recurrence: task.recurrence ?? undefined,
    subtasks: task.subtaskCounts,
    due: task.dueDate ?? undefined,
  };
}

function projectRecord(project: LiveProject, scope: WikiScope): EntityRecord | null {
  return project.workspaceId === scope.workspaceId
    ? {
        kind: "project",
        id: project.id,
        title: project.name,
        excerpt: project.description ? cardExcerpt(project.description) : undefined,
        key: project.slug || undefined,
        status: project.archivedAt ? "archived" : undefined,
        taskCount: project.statistics?.totalTasks,
        completion: project.statistics?.completionPercentage,
      }
    : null;
}

function memberRecord(user: Member): EntityRecord {
  return {
    kind: "user",
    id: user.id,
    title: user.name,
    role: user.role,
    email: user.email?.trim() || undefined,
    image: user.image ?? undefined,
  };
}

function listProjects(kaneo: ApiClient, workspaceId: string) {
  const query = new URLSearchParams({ workspaceId, includeArchived: "true" });
  return kaneo.get<LiveProject[]>(`/project?${query}`);
}

function listMembers(kaneo: ApiClient, workspaceId: string) {
  return kaneo.get<Member[]>(`/workspace/${encodeURIComponent(workspaceId)}/members`);
}

function matches(item: EntityRecord, term: string) {
  return !term || `${item.title} ${item.key ?? ""}`.toLowerCase().includes(term.toLowerCase());
}

function validRecords(items: (EntityRecord | null)[]) {
  const seen = new Set<string>();
  return items.filter((item): item is EntityRecord => {
    if (!item || !readEntity(item) || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export function searchDirectory(items: EntityRecord[], rawTerm: string) {
  const term = clean(rawTerm);
  return items.filter((item) => matches(item, term)).slice(0, searchLimit);
}

type DirectoryKind = Extract<EntityKind, "project" | "user">;
type ProjectKind = Exclude<EntityKind, DirectoryKind>;

export function isDirectoryKind(kind: EntityKind): kind is DirectoryKind {
  return kind === "project" || kind === "user";
}

export async function fetchEntityDirectory(apis: EntityApis, scope: WikiScope, kind: DirectoryKind) {
  return validRecords(
    kind === "project"
      ? (await listProjects(apis.kaneo, scope.workspaceId)).map((row) => projectRecord(row, scope))
      : (await listMembers(apis.kaneo, scope.workspaceId)).map(memberRecord),
  );
}

async function searchTasks({ kaneo }: EntityApis, scope: WikiScope, term: string) {
  const { projectId, workspaceId } = scope;
  if (term) {
    const query = new URLSearchParams({
      q: term,
      type: "tasks",
      workspaceId,
      projectId,
      limit: String(pageSize),
    });
    const { results: tasks } = await kaneo.get<{
      results: (Pick<LiveTask, "id" | "title" | "status" | "priority" | "projectId" | "workspaceId"> & {
        type: string;
        taskNumber?: number;
        projectSlug?: string;
      })[];
    }>(`/search?${query}`);
    return validRecords(
      tasks
        .filter(({ type }) => type === "task")
        .map((task) =>
          taskRecord(
            {
              ...task,
              number: task.taskNumber ?? null,
              assigneeName: null,
              dueDate: null,
            },
            scope,
            task.projectSlug,
          ),
        ),
    ).slice(0, searchLimit);
  }
  const { data } = await kaneo.get<{
    data: {
      id: string;
      workspaceId: string;
      slug: string;
      columns: { tasks: LiveTask[] }[];
      plannedTasks: LiveTask[];
      archivedTasks: LiveTask[];
    };
  }>(`/task/tasks/${encodeURIComponent(projectId)}?page=1&limit=${pageSize}`);
  if (data.id !== projectId || data.workspaceId !== workspaceId) return [];
  return validRecords(
    [...data.columns.flatMap(({ tasks }) => tasks), ...data.plannedTasks, ...data.archivedTasks].map((task) =>
      taskRecord(task, scope, data.slug),
    ),
  ).slice(0, searchLimit);
}

export async function searchEntities(apis: EntityApis, scope: WikiScope, kind: ProjectKind, rawTerm: string) {
  const term = clean(rawTerm);
  switch (kind) {
    case "page": {
      const query = new URLSearchParams({
        expectedWorkspaceId: scope.workspaceId,
        limit: String(pageSize),
        offset: "0",
      });
      if (term) query.set("q", term);
      const pages = await apis.wiki.get<PageSummary[]>(`${projectPath(scope.projectId)}/pages?${query}`);
      return validRecords(pages.map(pageRecord)).slice(0, searchLimit);
    }
    case "task":
      return searchTasks(apis, scope, term);
  }
}

export async function resolveEntity(apis: EntityApis, scope: WikiScope, reference: EntityReference) {
  const entity = readEntity(reference);
  if (!entity || isDirectoryKind(entity.kind)) return [];
  const { id } = entity;
  switch (entity.kind) {
    case "page": {
      const page = await apis.wiki.get<WikiPage>(workspacePath(pagePath(scope.projectId, id), scope.workspaceId));
      return validRecords([page.id === id ? pageRecord(page) : null]);
    }
    case "task": {
      const task = await apis.kaneo.get<LiveTask>(`/task/${encodeURIComponent(id)}?view=board`);
      const record = task.id === id && taskRecord(task, scope, scope.projectSlug);
      if (!record) return [];
      // Project raw Markdown to display text and exact counts before caching.
      record.descriptionDeferred = task.descriptionDeferred;
      if (task.description && !task.descriptionDeferred) {
        record.excerpt = cardExcerpt(task.description);
        record.checklist = checklistProgress(task.description) ?? undefined;
      }
      return [record];
    }
  }
}
