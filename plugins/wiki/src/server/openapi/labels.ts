import { tagInput, editTagInput, confirmationInput } from "../routes/tags.js";

import { z } from "zod";

import { workspaceQuery } from "../routes/support.js";
import { transferAcceptance, transferApproval, transferApprovalResult, transferSummary } from "../routes/transfer.js";
import { type Operation, project } from "./resources.js";
const tags = project + "/tags";
const tag = tags + "/{tagId}";
const tagResult = tagInput.extend({
  id: z.string(),
  version: z.int().positive(),
});
export const labelsOperations: Operation[] = [
  {
    path: tags + "/access",
    method: "get",
    id: "getWikiLabelAccess",
    query: workspaceQuery,
    result: z.object({
      create: z.boolean(),
      update: z.boolean(),
      remove: z.boolean(),
    }),
  },
  {
    path: tags,
    method: "get",
    id: "listWikiLabels",
    query: workspaceQuery,
    result: z.array(tagResult.extend({ count: z.int() })),
  },
  {
    path: tags,
    method: "post",
    id: "createWikiLabel",
    request: tagInput,
    result: tagResult,
    status: 201,
  },
  {
    path: tags + "/reconcile",
    method: "post",
    id: "reconcileWikiLabels",
    request: z.strictObject({}),
    status: 204,
  },
  {
    path: tag + "/impact",
    method: "get",
    id: "previewWikiLabelChange",
    query: workspaceQuery,
    result: confirmationInput.extend({ count: z.int(), tag: tagResult }),
  },
  {
    path: tag,
    method: "put",
    id: "updateWikiLabel",
    request: editTagInput,
    status: 204,
  },
  {
    path: tag + "/remove",
    method: "post",
    id: "removeWikiLabel",
    request: confirmationInput,
    status: 204,
  },
  {
    path: `${project}/transfer/approve`,
    method: "post",
    id: "approveWikiTransfer",
    result: transferApprovalResult,
    request: transferApproval,
  },
  {
    path: `${project}/transfer/accept`,
    method: "post",
    id: "acceptWikiTransfer",
    result: transferSummary,
    request: transferAcceptance,
  },
];
