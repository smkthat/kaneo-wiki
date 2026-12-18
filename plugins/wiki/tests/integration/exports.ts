import { expect } from "vitest";
import type { DatabaseFixture } from "./database.js";

export async function expectExportContains(call: DatabaseFixture["call"], pageId: string, content: string) {
  const response = await call("/projects/p1/exports", "POST", { pageId });
  expect(response.status).toBe(200);
  const zip = Buffer.from(await (await fetch((await response.json()).url)).arrayBuffer());
  expect(zip.includes(Buffer.from(content))).toBe(true);
}
