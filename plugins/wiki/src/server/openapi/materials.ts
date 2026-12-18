import { z } from "zod";

import { assetSchema, downloadQuery, exportInput, uploadInput } from "../../domain/assets.js";
import { documentLinkInput, documentLinkSchema } from "../../domain/document-links.js";

import { paging, workspaceQuery } from "../routes/support.js";

import { type Operation, project, document, assetList } from "./resources.js";
export const materialsOperations: Operation[] = [
  {
    path: `${document}/documents`,
    method: "get",
    id: "listWikiDocumentLinks",
    query: workspaceQuery,
    result: z.array(documentLinkSchema),
  },
  {
    path: `${document}/documents`,
    method: "post",
    id: "addWikiDocumentLink",
    request: documentLinkInput,
    result: documentLinkSchema,
    status: 201,
  },
  {
    path: `${document}/documents/{linkId}`,
    method: "delete",
    id: "removeWikiDocumentLink",
    status: 204,
  },
  {
    path: assetList,
    method: "get",
    id: "listWikiAssets",
    query: paging,
    result: z.array(assetSchema),
  },
  {
    path: assetList,
    method: "post",
    id: "uploadWikiAsset",
    request: uploadInput,
    result: assetSchema,
    status: 201,
  },
  {
    path: `${assetList}/{assetId}`,
    method: "delete",
    id: "unlinkWikiAsset",
    status: 204,
  },
  {
    path: `${assetList}/{assetId}/download`,
    method: "get",
    id: "downloadWikiAsset",
    query: downloadQuery,
    result: z.object({ url: z.url() }),
  },
  {
    path: `${project}/exports`,
    method: "post",
    id: "exportWikiPages",
    request: exportInput,
    optionalBody: true,
    result: z.object({ url: z.url(), skipped: z.array(z.string()) }),
  },
];
