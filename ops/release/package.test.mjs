import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { engine, packageName } from "../install/policy.mjs";

const manifest = JSON.parse(readFileSync("plugins/wiki/package.json", "utf8"));

test("the public package identifies Wiki and includes catalog metadata", () => {
  assert.equal(manifest.name, "kaneo-plugin-wiki");
  assert.equal(packageName, manifest.name);
  assert.equal(manifest.engines.kaneo, engine);
  assert.equal(manifest.kaneo.id, "wiki");
  assert.equal(manifest.kaneo.name, "Wiki");
  assert.ok(manifest.description.length > 0 && manifest.description.length <= 160);
  assert.ok(manifest.keywords.includes("kaneo-plugin"));
  assert.equal(manifest.repository.url, "git+https://github.com/smkthat/kaneo-wiki.git");
  assert.equal(manifest.homepage, "https://github.com/smkthat/kaneo-wiki#readme");
  assert.equal(manifest.bugs.url, "https://github.com/smkthat/kaneo-wiki/issues");
  for (const key of ["preinstall", "install", "postinstall"]) assert.ok(!Object.hasOwn(manifest.scripts, key));
  for (const key of ["dependencies", "optionalDependencies", "peerDependencies"])
    assert.equal(Object.keys(manifest[key] ?? {}).length, 0);
});

test("the package README explains host limits and links to canonical setup", () => {
  const readme = readFileSync("plugins/wiki/README.md", "utf8");
  assert.match(readme, /kaneo-plugin-wiki/);
  assert.match(readme, /experimental/i);
  assert.match(readme, /docs\/operations\/installer\.md/);
  assert.match(readme, /b93f839e648ecf644f1d4af6c4e1ce268ebb5b51/);
});
