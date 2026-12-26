/** Validate the candidate's actual installed engine and loaded package, with no version override. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { profile } from "./monitor.mjs";

const report = JSON.parse(readFileSync(0, "utf8"));
assert.equal(report.kaneoVersion, profile.engine);
assert.equal(report.kaneoVersionSource, "installation");
assert.equal(report.failed, 0);
const entries = report.plugins.filter((entry) => entry.id === "wiki");
assert.equal(entries.length, 1);
const [wiki] = entries;
assert.equal(wiki.packageName, "kaneo-plugin-wiki");
assert.equal(wiki.version, profile.wikiVersion);
assert.equal(wiki.status, "ok");
