/** Project scoped Kaneo and Wiki responses into display-only records. */
import type { PluginTask } from "@kaneo/plugin-sdk/web";
import type { PageSummary, WikiPage } from "../../../../contracts.js";
import { splitWikiSource } from "../../../../domain/source-body.js";
import type { WikiScope } from "../../../lib/wiki-data.js";
import type { CardLabel, Progress, Recurrence } from "./card-data.js";
import { cardExcerpt } from "./card-text.js";
import type { EntityReference } from "../../../../shared/document/entities/schema.js";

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

export type LiveTask = Pick<
  PluginTask,
  "id" | "projectId" | "title" | "number" | "status" | "priority" | "dueDate" | "assigneeName"
> &
  Partial<Pick<PluginTask, "description" | "assigneeId" | "startDate">> & {
    workspaceId?: string;
    startDay?: string | null;
    dueDay?: string | null;
    dueDateTimeZone?: string | null;
    createdAt?: string;
    descriptionDeferred?: boolean;
    recurrence?: Recurrence | null;
    subtaskCounts?: Progress;
  };

export type LiveProject = {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  archivedAt: string | null;
  description?: string | null;
  statistics: { totalTasks: number; completionPercentage: number };
};

export type Member = {
  id: string;
  name: string;
  role: string;
  email?: string | null;
  image?: string | null;
};

export function pageRecord(page: PageSummary & Partial<WikiPage>): EntityRecord | null {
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

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

/** Reject malformed SDK dates, including impossible days normalized by Date. */
function calendarDay(value: unknown): value is string {
  if (typeof value !== "string" || !dayPattern.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Mirror Kaneo's selected day for raw API timestamps. Keep legacy timestamps local. */
function taskDate(day: unknown, raw: string | null | undefined, timeZone?: string | null) {
  if (calendarDay(day)) return day;
  if (typeof raw !== "string" || !raw || !Number.isFinite(Date.parse(raw))) return undefined;
  if (dayPattern.test(raw)) return calendarDay(raw) ? raw : undefined;
  if (!timeZone || typeof timeZone !== "string") return raw;
  try {
    const parts = new Intl.DateTimeFormat("en", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone,
    }).formatToParts(new Date(raw));
    const { year, month, day: date } = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${year}-${month}-${date}`;
  } catch {
    // Older browsers may not recognize the selected zone.
    return raw;
  }
}

/** Apply the due date's zone to the entire range only when a due date exists. */
export function taskRecord(task: LiveTask, scope: WikiScope, slug?: string): EntityRecord | null {
  if (task.projectId !== scope.projectId || (task.workspaceId !== undefined && task.workspaceId !== scope.workspaceId))
    return null;
  const due = taskDate(task.dueDay, task.dueDate, task.dueDateTimeZone);
  return {
    kind: "task",
    id: task.id,
    title: task.title,
    key: typeof task.number === "number" ? `${slug ?? "#"}${slug ? "-" : ""}${task.number}` : undefined,
    status: task.status,
    priority: task.priority && task.priority !== "no-priority" ? task.priority : undefined,
    assignee: task.assigneeName ?? undefined,
    assigneeId: task.assigneeId ?? undefined,
    start: taskDate(task.startDay, task.startDate, due ? task.dueDateTimeZone : null),
    created: task.createdAt,
    recurrence: task.recurrence ?? undefined,
    subtasks: task.subtaskCounts,
    due,
  };
}

export function projectRecord(project: LiveProject, scope: WikiScope): EntityRecord | null {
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

export function memberRecord(user: Member): EntityRecord {
  return {
    kind: "user",
    id: user.id,
    title: user.name,
    role: user.role,
    email: user.email?.trim() || undefined,
    image: user.image ?? undefined,
  };
}
