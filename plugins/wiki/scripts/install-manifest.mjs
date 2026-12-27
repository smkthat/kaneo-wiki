import { createHash } from "node:crypto";

export const installFlag = "--install";

export function installMetadata(migrator) {
  return { flag: installFlag, sha256: createHash("sha256").update(migrator).digest("hex") };
}

// Pin the installation contract independently of the files shipped in a tarball.
// Extend only after rehearsing the new schema and its recovery.
export const installMigrations = {
  "001_pages.sql": "204f2f0aebe9067e2d4782a55d9a67a5e0a70378695b3d2ab7783ebfc54e4383",
  "002_assets.sql": "c46bcbf9829ac539daf0dd356466ae87fb1b4c9f26fbc06834601a2a9b669202",
  "003_document_links.sql": "99b919aca2371d44c3a91b491c413cb265eb3e4ac3dccf30fdbe1907048b4c19",
  "004_material_history.sql": "6a20b9bfa1702ad618787660b95b85593b4a5cd238f0669feb7032d163304afb",
  "005_collaboration.sql": "0745efed9df4bcf8510e4f9676336318b4160d63efd4d1f5e06cb5b8f88b2384",
  "006_page_review.sql": "d1f030b394ad2c9dcddd120802dd69c0b38c5b3a3d35efef8642de2ae1364ab3",
  "007_card_defaults.sql": "1d915b91d11c40db702b654ef1c333820d6b92f12eb5c4e46c488907d490f6d0",
  "008_project_transfer.sql": "aa05fded82990dba249970149c51fc9e5f7262f4722854106214cb9043c290ec",
  "009_project_tags.sql": "dcea9540cb6a89c147f335abfac0494b5d8d6a7d520494545c0042331019495e",
  "010_task_projection.sql": "38afce90847b872c3c192a440ab4ede7db4130437cbabdbbfae7f430541c6bb3",
  "011_document_targets.sql": "5f26a03ccf9eb2cb8c24d360efa3c24c58bbcdf77f5bfa2ba2ef279be0b034d6",
  "012_markdown_conversion.sql": "a1242ddb002ace9854f2d6f64bcd2f7aa284d87ab78980709f025f24de963f07",
  "013_collaboration_source.sql": "8a85525cea8da2960e1a6c940f54a4b4fe68076447eded27fab717f7a338947e",
  "014_review_anchor_original.sql": "19e7f044395a7a46f5c591d834bcef4fead8438da92333723065ee37eb8f7476",
  "015_revalidate_collaboration.sql": "0ae629dd46fe578573d75598e18e213b83b8ae6eadcfb0da4021e443a6a5f9a4",
};

export function checkMigrationList(names) {
  const expected = Object.keys(installMigrations);
  if (names.length !== expected.length || expected.some((name, i) => name !== names[i]))
    throw new Error("Incomplete installation migrations");
}
