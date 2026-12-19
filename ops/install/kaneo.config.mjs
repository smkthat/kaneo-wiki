import { pathToFileURL } from "node:url";
import wiki from "@local/kaneo-wiki";
import { optionsFor } from "./storage.mjs";

const { default: base } = await import(pathToFileURL(process.env.WIKI_ORIGINAL_CONFIG).href);
const plugin = wiki({ databaseUrl: process.env.WIKI_DATABASE_URL, storage: optionsFor(process.env) });
if (
  !base ||
  Object.getPrototypeOf(base) !== Object.prototype ||
  !Array.isArray(base.plugins ?? []) ||
  plugin.apiVersion !== 1 ||
  !plugin.options.databaseUrl ||
  plugin.options.databaseUrl !== process.env.WIKI_DATABASE_URL
)
  throw new Error("Check the original plugin configuration and Wiki API");
export default { ...base, plugins: [...(base.plugins ?? []), plugin] };
