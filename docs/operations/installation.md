---
title: "Try Wiki with Docker Compose"
description: "Start a new local Kaneo instance with Wiki and create your first page."
status: ACTIVE
version: "2.0.3"
date: "2026-12-26"
reason: "Keep existing previews on their original host during candidate tests."
tags: [technical, wiki, plugins]
---

# Try Wiki with Docker Compose

This experimental preview creates a separate Kaneo instance and two PostgreSQL
databases in one Docker volume. Use test data. For an existing installation,
[check compatibility](compatibility.md) first.

## Start

On macOS or Linux, start a local Docker Engine with Compose 2.24+. Run this
from the repository root in Bash. The first build needs internet access.

```bash
./wiki
```

1. When `Open` appears, visit the printed address in a private window
   (default [http://127.0.0.1:45881](http://127.0.0.1:45881)).
2. Sign up and create a workspace and project. As workspace owner, open
   **Settings → Plugins** under the workspace name and enable **Wiki**.
3. Open **Wiki** in the sidebar, select the project and click
   [New page](../user/editor.md#write-and-arrange-blocks).

Editing works without S3. [Configure storage](maintenance.md#storage) for files and ZIPs.

## Stop and resume

Run `./wiki stop` to stop and `./wiki` in the same directory to resume.
Keep the Docker volume, image and private `.wiki-local/` directory.
The launcher refuses a cached image whose host revision differs from this checkout.
If a volume remains after an interrupted launch, restore the original image before retrying.
Use the original checkout to resume it. You can still stop it and [back up its data](maintenance.md#back-up-the-local-preview).
Test the [development candidate](compatibility.md#development-candidate) in a new directory.

## Related documents

[Backups and maintenance](maintenance.md) · [Documentation index](../README.md)
