import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const target = "output/wiki-release";
const branch = execFileSync("git", ["branch", "--show-current"], { encoding: "utf8" }).trim();
const { version } = JSON.parse(readFileSync("plugins/wiki/package.json", "utf8"));
const read = (file) => readFileSync(`${target}/${file}`, "utf8").trim();
const draft = `## Wiki ${version} release review

Source branch: ${branch || "(detached)"}.

- [ ] Use a same-repository release/wiki-<number>-v${version} branch into develop.
- [ ] Confirm the version bump, dated changelog, host revision and upgrade instructions.
- [ ] Run make release-check on the final commit. Include results and the rollback rehearsal.
- [ ] Verify checksums against the corresponding build and test the CI candidate.
- [ ] Request the owner's merge only when ready to publish.

Local build

    ${read("SHA256SUMS")}

${read("notes.md")}
`;
writeFileSync(`${target}/pull-request.md`, draft);
console.log("Local draft only: output/wiki-release/pull-request.md");
