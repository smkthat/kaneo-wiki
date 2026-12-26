---
title: "Monitor stable Kaneo releases"
description: "Read a source report, enable a durable journal and qualify an exact pair in a disposable guest."
status: ACTIVE
version: "1.0.2"
date: "2026-12-26"
reason: "Explain attempt-bound dispatch and continued discovery after a release is withdrawn."
tags: [technical, wiki, plugins]
---

# Monitor stable Kaneo releases

The [compatibility workflow](../../.github/workflows/compatibility.yml) proposes rows for the
[compatibility matrix](compatibility.md#check-compatibility-first). Review the exact host SHA, package
digest, profile and evidence before editing the matrix. No step updates an installation, publishes a
package, changes a pin or submits a PR.

## Read the daily report

On the default branch `develop`, GitHub Actions checks [Kaneo releases](https://github.com/usekaneo/kaneo/releases)
at 03:17 UTC. The owner can run **Check Kaneo release compatibility** on `develop` with an optional
published `vX.Y.Z` tag. Use **force** with a tag to start a new attempt after review. Active leases
and identity holds cannot be overridden. Leave **worker** empty. With the journal enabled, a manual
retry survives a temporary tag lookup failure until the next attempt starts. The report lists
pending requests.

The eight-minute job reads every page, skips drafts, prereleases and unrelated tags, resolves annotated
and lightweight tags to commits, and inspects source as data. It checks Plugin Host startup, route
registration, API v1, the web host, CLI command and dependencies, loader and root engine.
The [profile](../../ops/checks/compatibility/monitor.mjs) pins the exact
[published Wiki 0.4.1 archive](compatibility.md#published-041) and its engine `2.50.0`.
Changes to the development manifest and npm channels leave this pair unchanged.

| Report state                   | Operator action                                                                                                         |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Incompatible                   | Check the known missing host in v2.52.0 or v2.53.0, or an exact engine mismatch.                                        |
| Unverified, inconclusive       | Review unfamiliar paths, version syntax or dependencies. Update the probes and bump the profile revision when needed.   |
| Unverified, waiting or running | A source match needs the isolated checks below. Without a guest the pair stays waiting.                                 |
| Hold                           | Investigate a moved tag before any further work. Preserve the journal and review a specific correction before resuming. |
| Infrastructure failure         | Check GitHub limits, VM availability and the harness. A failed build or check alone cannot establish incompatibility.   |
| Tested                         | Review the recorded architecture, local image ID and checks. This covers the exact source build only.                   |

This procedure builds the tagged source unchanged. It never substitutes `main` or runs an official image.
Qualifying an official image separately requires its own immutable digest, a matching revision label and
a separate test record. A source build cannot qualify another image.

## Enable persistent results

By default the workflow has read access and produces a preview in its run summary. Without a journal
it repeats source checks and cannot dispatch VM work. After explicit owner approval, restrict writes to
the dedicated `wiki-compatibility` branch to the trusted workflow, prevent force pushes and deletion,
and set the repository variable `WIKI_COMPATIBILITY_LEDGER` to `true`. Only the recording job requests
`contents: write`. The first complete scan creates an orphan branch containing only `results.json`.
Treat its contents as public. Keep credentials, raw responses and guest logs out of the journal.

The first scan needs v2.53.0 to seed earlier stable release IDs and checks the control itself.
Later scans keep that seed and continue processing other tags if the control disappears.
A manual request for a withdrawn known tag saves its hold and the other scan results before failing.
The journal retains the first release ID and resolved commit per tag across profiles.
A withdrawn release, replacement ID or moved SHA puts the tag on hold. The workflow saves a hold
even when the change is first detected during a claim or result submission. Restoring the previous
SHA or ID alone cannot clear it.
Subsequent scans include every missing ID, even a late patch in an older series. Manual selection
can include older tags. Incomplete listings, rate limits and conflicting IDs stop a scan without
replacing the seed. Per-source failures retry on a subsequent scan after six hours. Runs serialize,
and a racing update cannot fast-forward from the wrong parent. Unchanged scans create no commit.

The key combines source SHA, Wiki archive SHA-256, profile and check revision. Increment the revision
when check semantics change. The branch history retains previous attempts. Review any hold or malformed
journal against that history before authorizing a correction. Stop the dispatcher and unset the variable
to return to preview mode. Keep the branch for recovery and later resumption.

## Connect a disposable VM

Keep the public repository free of personal self-hosted runners. The optional
[dispatcher](../../ops/checks/compatibility/dispatch.mjs) polls GitHub from a separate trusted
machine. The operator supplies one fresh local Linux VM per pair and destroys it after every attempt,
including timeout or failure. The scripts do not create or attest a hypervisor. Without these controls,
leave the dispatcher off.

1. Isolate the guest from private and production networks, metadata endpoints, host mounts, personal
   home directories, credentials, agents and the host Docker socket. Restrict outbound access to the
   public build dependencies. Limit resources and enforce a hard lifetime outside the guest.
2. Install [host prerequisites](../development/host-check.md#build-the-host), Chromium with the locked
   Playwright version, Git and systemd tools inside the VM. Give the dedicated `wiki-check` user a
   fresh home and its own guest Docker engine at `unix:///var/run/docker.sock`. Put Node 24, npm and
   Docker on `/usr/local/bin:/usr/bin:/bin`. Prepare a clean, trusted checkout of the current
   `develop` SHA at `/opt/kaneo-wiki` with locked dependencies and a writable `output` directory.
   Include the full Wiki Git history. The profile extracts only `ops/checks/browser/` from trusted
   Wiki release commit `df24e686b137245fc95bb606f6a77cdcf3cca65e` into a temporary directory
   for the published UI. Missing local objects stop the check. Leave out local configuration and credentials.
3. At guest creation, have root write that exact Wiki SHA to `/run/wiki-compatibility`, mode `0444`.
   Forward only local `127.0.0.1:42222` to the guest SSH service. Pin its verified host key under
   `[127.0.0.1]:42222` in the dispatcher's `~/.ssh/wiki-compatibility_known_hosts`. Use a dedicated
   `~/.ssh/wiki-compatibility` key, restrict forwarding and restrict that login to the guest command
   in the dispatcher. Keep the private key outside the VM.
4. On the dispatcher use a separate clean checkout at the same approved SHA. Supply
   `WIKI_DISPATCH_TOKEN` through the local secret manager for the repository owner, restricted to this
   repository with Contents read and Actions write. Never send the token into the guest.
   From the checkout root schedule the following command on a local timer with overlapping runs disabled.

```bash
WIKI_DISPOSABLE_VM=enabled node ops/checks/compatibility/dispatch.mjs
```

Each invocation selects one waiting pair or prints `idle`. A failed readiness probe prints `waiting`
without claiming work. The dispatcher requests a two-hour lease through the trusted workflow and
waits for a matching attempt number and nonce in the journal. Both claim and result recheck the
attempt, published release ID, tag SHA and approved Wiki checkout. Messages from a previous
attempt cannot qualify a retry. Unacknowledged results stay unverified. A later scan recovers
an expired lease. Check the latest run and journal before retrying after interrupted dispatch.

The [guest entry](../../ops/checks/compatibility/guest.sh) verifies the archive digest, fetches the
tag, checks its commit, builds from `git archive` and verifies the local image ID and revision.
It runs the [host suite](../development/host-check.md#verify-the-package) without S3, then with Moto
and Chromium. Coverage includes migrations, CLI inventory, access and restricted keys, cross-project
denials, retained history, file bytes, ZIP, two editors, interrupted sync and saved state after
reconnection. Only an exact architecture and image ID receipt after both modes can yield `verified`.
Any other execution result is a retryable failure. There is no guest write access to GitHub.
The ordinary [pinned image check](../../ops/host/check-image.sh) remains mandatory for local checks.

## Rehearse on the known reference

To validate the published profile independently of release discovery, use the verified archive
with the [reference host](compatibility.md#published-041) built at
`ed9a40fb66dfc2a756e1023b294033dfd0b57017`. Follow the
[host build procedure](../development/host-check.md#build-the-host) with that exact revision and
image name `kaneo-wiki-host:ed9a40fb`. Run the following in a full Wiki checkout on a disposable test host.

```bash
bash ops/checks/compatibility/check-reference.sh output/wiki-release/kaneo-plugin-wiki-0.4.1.tgz
```

This checks the full image revision, archive digest and CLI inventory, then exercises both storage
modes and the release browser suite. The reference command accepts no other image or archive.
It does not update the journal or change the current development host.

## Related documents

- [Documentation index](../README.md) for all operator procedures.
- [Compatibility matrix](compatibility.md) for reviewed results.
- [Development commands](../development/commands.md) for local tests, including `make test-ops`.
- [Releases](releases.md) for the separate publication process.
