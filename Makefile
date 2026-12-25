# Portable to macOS GNU Make 3.81. Keep operations in scripts usable without Make.
.DEFAULT_GOAL := help
.NOTPARALLEL:
ARCHIVE = output/wiki-release/$$(awk '{print $$2}' output/wiki-release/SHA256SUMS)
.PHONY: help doctor install build typecheck lint complexity test test-ops format format-check docs-check check prepare-develop check-develop pack dev dev-stop dev-logs \
        smoke smoke-files upgrade-check ci release-check release-prepare pilot-status pilot-backup pilot-update

help: ## Show available commands. Nothing runs by default.
	@awk 'BEGIN {FS = ":.*## "} /^[a-z-]+:.*## / {printf "  %-18s %s\n", $$1, $$2}' Makefile

doctor: ## Inspect local tools, host image and ports without changing them.
	@node ops/host/doctor.mjs

install: ## Install the workspace with the pinned lockfile.
	pnpm install --frozen-lockfile

build: ## Build the SDK, Wiki package and license inventory.
	pnpm build

typecheck: ## Check TypeScript against the local SDK.
	pnpm sdk:build
	pnpm typecheck

lint: ## Lint the plugin and operations scripts.
	pnpm lint

complexity: ## Report Wiki source functions above complexity 12.
	@find plugins/wiki/src -type f \( -name '*.ts' -o -name '*.tsx' \) \
		! -name '*.d.ts' ! -name '*.test.*' ! -name '*.spec.*' ! -name '*.typecheck.ts' \
		-exec env WIKI_REPORT_COMPLEXITY=1 pnpm exec vp lint {} +

test-ops: ## Run the operations suites without scanning the pilot runtime.
	node --test "ops/{checks,dev,host,install,pilot,preview,release}/**/*.test.mjs"

test: test-ops ## Run fast tests. Set TEST to one plugin test file to focus the run.
	env -u WIKI_TEST_DATABASE_URL -u WIKI_TEST_S3_ENDPOINT pnpm --filter kaneo-plugin-wiki test $${TEST:+"$$TEST"}

docs-check: ## Check Markdown, metadata, relative links and anchors.
	pnpm exec markdownlint-cli2 "*.md" "docs/**/*.md" ".github/PULL_REQUEST_TEMPLATE.md"
	node ops/checks/project/check-docs.mjs

format: ## Format project files with Oxfmt.
	pnpm format

format-check: ## Check project formatting without writing.
	pnpm format:check

check: docs-check format-check typecheck lint test ## Run everyday checks without a database or Docker.

prepare-develop: ## Stage removal of all tracked .work/ notes for develop. Keep the local files.
	@git diff --cached --quiet || { echo "Review staged changes first."; exit 1; }
	@git diff --quiet -- .work || { echo "Review modified .work/ files first."; exit 1; }
	git rm -r --cached --ignore-unmatch -- .work

check-develop: ## Check that the current commit and index exclude .work/ before a PR to develop.
	node ops/checks/project/check-pr.mjs --develop

pack: build ## Verify the package, print the archive path and SHA-256.
	pnpm --filter kaneo-plugin-wiki pack --pack-destination "$$PWD/output/wiki-release"
	@node ops/release/wiki-release.mjs --dry-run > /dev/null
	@node plugins/wiki/scripts/licenses.mjs --check "$(ARCHIVE)"
	@awk '{print $$1 "  output/wiki-release/" $$2}' output/wiki-release/SHA256SUMS

dev: pack ## Run an independent persistent development host on port 43881.
	bash ops/dev/dev.sh start

dev-stop: ## Stop the development host and keep its volumes.
	bash ops/dev/dev.sh stop

dev-logs: ## Show recent development logs.
	bash ops/dev/dev.sh logs

smoke: pack ## Exercise the packed plugin without object storage.
	bash ops/checks/host/check-host.sh "$(ARCHIVE)"

smoke-files: pack ## Exercise the packed plugin with temporary S3 storage.
	bash ops/checks/host/check-host.sh "$(ARCHIVE)" --files

upgrade-check: pack ## Rehearse installation, upgrade and restore on temporary data.
	bash ops/checks/host/check-local.sh upgrade

ci: docs-check format-check pack lint ## Run full local checks with PostgreSQL, S3 and Chromium.
	pnpm typecheck
	node ops/checks/browser/check-browser-math-styles.mjs
	$(MAKE) test-ops
	bash ops/checks/host/check-local.sh ci
	env -u WIKI_CHECK_PAUSE -u WIKI_CHECK_FIXTURE -u WIKI_CHECK_BROWSER bash ops/checks/host/check-host.sh "$(ARCHIVE)"
	env -u WIKI_CHECK_PAUSE WIKI_CHECK_BROWSER=1 bash ops/checks/host/check-host.sh "$(ARCHIVE)" --files
	cd output/wiki-release && shasum -a 256 -c SHA256SUMS

release-check: ci ## Rehearse the full candidate without publishing.
	node ops/release/wiki-release.mjs --dry-run --verify

release-prepare: pack ## Draft a local release checklist and PR body.
	node ops/release/prepare-release.mjs

pilot-status: ## Inspect the explicitly named PILOT_PROJECT.
	node ops/pilot/pilot-control.mjs status

pilot-backup: ## Back up a stopped pilot to a new PILOT_BACKUP directory.
	node ops/pilot/pilot-control.mjs backup

pilot-update: ## Update an explicit target with verified backup, archive and digest.
	node ops/pilot/pilot-control.mjs update
