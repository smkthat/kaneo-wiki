import { forwardQuery, reverseQuery, taskIdBatch, taskScopeQuery } from "../routes/task-relations.js";
import { z } from "zod";

import {
  createInput,
  historyQuery,
  moveInput,
  restoreInput,
  restoreRevisionInput,
  updateInput,
} from "../../domain/input.js";

import { cardDefaultInput, cardKind } from "../routes/card-defaults.js";

import { linkedTasksQuery, pageQuery, paging, workspaceQuery } from "../routes/support.js";

import {
  type Operation,
  summary,
  page,
  revisions,
  project,
  cardDefaults,
  preferences,
  cardDefault,
  pages,
  document,
  linked,
  taskRows,
} from "./resources.js";
export const pagesOperations: Operation[] = [
  {
    path: `${project}/access`,
    method: "get",
    id: "getWikiProjectAccess",
    query: workspaceQuery,
    result: z.object({ canWrite: z.boolean(), canRestore: z.boolean() }),
  },
  {
    path: cardDefaults,
    method: "get",
    id: "listWikiCardDefaults",
    result: z.partialRecord(cardKind, cardDefault),
  },
  {
    path: `${cardDefaults}/{kind}`,
    method: "put",
    id: "saveWikiCardDefault",
    request: cardDefaultInput.extend({ preferences }),
    result: cardDefault,
  },
  {
    path: pages,
    method: "get",
    id: "listWikiPages",
    query: pageQuery,
    result: z.array(summary),
  },
  {
    path: pages,
    method: "post",
    id: "createWikiPage",
    request: createInput,
    result: page,
    status: 201,
  },
  {
    path: `${project}/trash`,
    method: "get",
    id: "listWikiTrash",
    query: paging,
    result: z.array(summary),
  },
  {
    path: document,
    method: "get",
    id: "getWikiPage",
    query: workspaceQuery,
    result: page,
  },
  {
    path: document,
    method: "patch",
    id: "saveWikiPage",
    request: updateInput,
    result: page,
  },
  {
    path: `${document}/move`,
    method: "post",
    id: "moveWikiPage",
    request: moveInput,
    result: page,
  },
  {
    path: `${document}/trash`,
    method: "post",
    id: "trashWikiPage",
    result: page,
  },
  {
    path: `${document}/restore`,
    method: "post",
    id: "restoreWikiPage",
    request: restoreInput,
    optionalBody: true,
    result: page,
  },
  {
    path: `${document}/revisions`,
    method: "get",
    id: "listWikiRevisions",
    query: historyQuery,
    result: revisions,
  },
  {
    path: `${document}/revisions/{revision}/restore`,
    method: "post",
    id: "restoreWikiRevision",
    request: restoreRevisionInput,
    result: page,
  },
  {
    path: `${document}/tasks`,
    method: "get",
    id: "listWikiPageTasks",
    query: linkedTasksQuery,
    result: z.union([taskRows, z.object({ items: taskRows, nextOffset: z.int().nullable() })]),
  },
  {
    path: `${document}/related-tasks`,
    method: "get",
    id: "listRelatedWikiTasks",
    query: forwardQuery,
    result: z.object({
      items: z.array(
        z.object({
          taskId: z.string(),
          manual: z.boolean(),
          count: z.int().nonnegative(),
        }),
      ),
      nextOffset: z.int().nullable(),
    }),
  },
  {
    path: `${document}/readable-task-ids`,
    method: "post",
    id: "readableWikiTasks",
    query: taskScopeQuery,
    request: taskIdBatch,
    result: z.array(z.string()),
  },
  {
    path: `${project}/tasks/{taskId}/related-pages`,
    method: "get",
    id: "listRelatedWikiPages",
    query: reverseQuery,
    result: z.object({
      items: z.array(summary.extend({ manual: z.boolean(), count: z.int().nonnegative() })),
      next: z.object({ title: z.string(), id: z.string() }).nullable(),
    }),
  },

  {
    path: linked,
    method: "get",
    id: "listTaskWikiPages",
    query: paging,
    result: z.array(summary),
  },
  {
    path: `${linked}/{pageId}`,
    method: "put",
    id: "linkWikiTask",
    status: 204,
  },
  {
    path: `${linked}/{pageId}`,
    method: "delete",
    id: "unlinkWikiTask",
    status: 204,
  },
];
