import { z } from "zod";

import {
  batchInput,
  commentInput,
  decisionInput,
  resolveInput,
  reviewAnchor,
  reviewChanges,
  reviewId,
  suggestion,
  suggestionInput,
  thread,
  threadInput,
} from "../../shared/review/contracts.js";
import { peerSchema, syncInput, vectorSchema } from "../collaboration/protocol.js";

import { suggestionQuery, threadQuery } from "../review/routes.js";

import {
  type Operation,
  page,
  document,
  review,
  threads,
  threadPath,
  comments,
  commentPath,
  suggestions,
} from "./resources.js";
export const collaborationOperations: Operation[] = [
  {
    path: `${review}/changes`,
    method: "get",
    id: "getWikiReviewChanges",
    result: reviewChanges,
  },
  {
    path: `${review}/summary`,
    method: "get",
    id: "getWikiReviewSummary",
    result: z.object({
      revision: z.int().positive(),
      pending: z.int().nonnegative(),
      anchors: z.array(
        reviewId.extend({
          mappedAnchor: reviewAnchor.extend({ quote: z.literal("") }),
        }),
      ),
    }),
  },
  {
    path: threads,
    method: "get",
    id: "listWikiThreads",
    query: threadQuery,
    result: z.array(thread),
  },
  {
    path: threads,
    method: "post",
    id: "createWikiThread",
    request: threadInput,
    result: reviewId,
    status: 201,
  },
  {
    path: threadPath,
    method: "patch",
    id: "resolveWikiThread",
    request: resolveInput,
    status: 204,
  },
  { path: threadPath, method: "delete", id: "deleteWikiThread", status: 204 },
  {
    path: comments,
    method: "post",
    id: "replyToWikiThread",
    request: commentInput,
    result: reviewId,
    status: 201,
  },
  {
    path: commentPath,
    method: "patch",
    id: "editWikiComment",
    request: commentInput,
    status: 204,
  },
  { path: commentPath, method: "delete", id: "deleteWikiComment", status: 204 },
  {
    path: suggestions,
    method: "get",
    id: "listWikiSuggestions",
    query: suggestionQuery,
    result: z.array(suggestion),
  },
  {
    path: suggestions,
    method: "post",
    id: "createWikiSuggestion",
    request: suggestionInput,
    result: reviewId,
    status: 201,
  },
  {
    path: `${suggestions}/batch`,
    method: "post",
    id: "createWikiSuggestions",
    request: batchInput,
    result: z.object({ ids: z.array(reviewId.shape.id) }),
    status: 201,
  },
  {
    path: `${review}/decisions`,
    method: "post",
    id: "decideWikiSuggestions",
    request: decisionInput,
    result: page,
  },
  {
    path: `${document}/sync/open`,
    method: "post",
    id: "openWikiCollaboration",
    request: z.strictObject({}),
    result: z.object({
      generation: z.uuid(),
      vector: vectorSchema,
      update: z.string(),
      page,
    }),
  },
  {
    path: `${document}/sync`,
    method: "post",
    id: "syncWikiCollaboration",
    request: syncInput,
    result: z.object({
      generation: z.uuid(),
      vector: vectorSchema,
      update: z.string().optional(),
      page: page.optional(),
      peers: z.array(peerSchema),
    }),
  },
];
