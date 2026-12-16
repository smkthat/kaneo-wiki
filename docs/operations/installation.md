---
title: "Try Wiki with Docker Compose"
description: "Start a new local Kaneo instance with Wiki and create your first page."
status: ACTIVE
version: "2.0.1"
date: "2026-12-16"
reason: "Keep the first launch short and link to maintenance separately."
tags: [technical, wiki, plugins]
---

# Try Wiki with Docker Compose

This experimental preview runs a separate local copy of Kaneo. Use test data.

## Start

Start Docker with Compose 2.24+ on macOS or Linux. The first build needs
internet access and may take a few minutes. Run this in Bash from the repository root.

```bash
./wiki
```

Visit the address printed after `Open` in a private window. Sign up and create
a workspace and project. In **Settings**, open **Plugins** under your workspace
name and enable **Wiki**. Return to the workspace, open **Wiki** in the sidebar
and choose the project. Click [New page](../user/editor.md#write-and-arrange-blocks).

## Stop and resume

Stop with `./wiki stop`. To resume, repeat the start command in the same directory.
Keep the Docker volume and private `.wiki-local/` directory.

## Related documents

[Backups and maintenance](maintenance.md) · [Documentation index](../README.md)
