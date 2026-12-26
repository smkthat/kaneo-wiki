/** Describe the Wiki HTTP operations from their shared contracts. */
import { z } from "zod";
import manifest from "../../package.json" with { type: "json" };
import { cardKind } from "./routes/card-defaults.js";
import { labelsOperations } from "./openapi/labels.js";
import { collaborationOperations } from "./openapi/collaboration.js";
import { materialsOperations } from "./openapi/materials.js";
import { pagesOperations } from "./openapi/pages.js";
const operations = [...labelsOperations, ...collaborationOperations, ...materialsOperations, ...pagesOperations];
function jsonSchema(schema: z.ZodType) {
  const { $schema: _, ...result } = z.toJSONSchema(schema, { io: "input" });
  return result;
}
const json = (schema: z.ZodType) => ({
  "application/json": { schema: jsonSchema(schema) },
});

/** Group operations by path without replacing previously registered methods. */
export function generateWikiOpenApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of operations) {
    const parameters: unknown[] = Array.from(op.path.matchAll(/\{(\w+)\}/g), ([, name]) => ({
      in: "path",
      name,
      required: true,
      schema:
        name === "revision"
          ? { type: "integer", minimum: 1 }
          : name === "kind"
            ? jsonSchema(cardKind)
            : { type: "string" },
    }));
    if (op.query) {
      const { properties: fields = {}, required = [] } = jsonSchema(op.query);
      parameters.push(
        ...Object.entries(fields).map(([name, schema]) => ({
          in: "query",
          name,
          required: required.includes(name),
          schema,
        })),
      );
    }
    const responses: Record<string, unknown> = {
      [op.status ?? 200]: {
        description: "Success",
        ...(op.result && { content: json(op.result) }),
      },
      "400": { description: "Invalid request" },
      "401": { description: "Authentication required" },
      "403": { description: "Insufficient permissions" },
      "404": {
        description: "Resource unavailable in this project or plugin disabled",
      },
      "503": { description: "Wiki database or host unavailable" },
    };
    if (op.method !== "get") {
      if (!op.query?.shape.expectedWorkspaceId)
        parameters.push({
          in: "query",
          name: "expectedWorkspaceId",
          required: false,
          schema: { type: "string", minLength: 1 },
          description: "Workspace in which the operation started. A moved project returns 404.",
        });
      responses["408"] = { description: "Request body timed out" };
      responses["409"] = { description: "Revision or tree conflict" };
      responses["413"] = { description: "Request body exceeds the byte limit" };
    }
    if (op.id === "saveWikiCardDefault") responses["409"] = { description: "wiki_card_default_conflict" };
    if (op.id === "saveWikiPage" || op.id === "createWikiPage")
      responses["409"] = {
        description:
          "Revision or tree conflict, or wiki_label_selection_changed. Refresh the directory and reselect the changed label.",
      };
    if (op.id === "openWikiCollaboration")
      responses["422"] = {
        description: "This page requires Markdown source editing.",
      };
    if (op.id === "syncWikiCollaboration")
      responses["409"] = {
        description:
          "wiki_generation_conflict, wiki_title_conflict, wiki_label_conflict or wiki_label_selection_changed. For a label conflict, sync without labels to read the saved set. For a changed selection, refresh the directory and reselect the label.",
      };
    const methods = (paths[op.path] ??= {});
    methods[op.method] = {
      operationId: op.id,
      parameters,
      responses,
      ...(op.request && {
        requestBody: { required: !op.optionalBody, content: json(op.request) },
      }),
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "Kaneo Wiki", version: manifest.version },
    servers: [{ url: "/api/plugins/wiki" }],
    paths,
  };
}
