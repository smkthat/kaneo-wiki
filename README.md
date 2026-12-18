<!-- markdownlint-disable-next-line MD041 -->
<p align="center">
  <a href="README.ru.md"><img src="docs/assets/readme/badges/languages-en.svg"
    alt="English selected. Switch to Русский"></a>
</p>

<h1 align="center">
  <img src="docs/assets/readme/badges/book.svg" width="30" alt=""> Wiki for Kaneo
</h1>

Wiki is an optional plugin for Kaneo. Record team decisions, write guides together
and add task cards that show the latest status right on the page.

<table>
<tr>
  <td><a href="docs/operations/compatibility.md"><img
    src="docs/assets/readme/badges/preview.svg" alt="Experimental preview"></a></td>
  <td><a href="docs/decisions/host-integration.md"><img
    src="docs/assets/readme/badges/api.svg" alt="Plugin API v1"></a></td>
  <td><a href="LICENSE"><img
    src="docs/assets/readme/badges/license.svg" alt="MIT license"></a></td>
</tr>
</table>

<p align="center">
  <a href="#wiki-in-action">Demo</a> ·
  <a href="docs/features/README.md">Feature catalog</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#under-the-hood">Under the hood</a> ·
  <a href="#ideas-for-the-future-of-wiki">Ideas</a> ·
  <a href="#help-shape-wiki">Contribute</a>
</p>

![Keep project knowledge close to the work. The release handbook is open in the Wiki tree.](docs/assets/readme/en/cover.webp)

> [!WARNING]
> **Experimental preview · Requires a Kaneo build with Plugin Host.**
> New local previews (`./wiki`), development (`make dev`) and the pilot use
> Kaneo core at [`ed9a40fb`][host] from the [`main` branch][core].
> Releases [v2.52.0][release] and [v2.53.0][release53] cannot load Wiki.
>
> Production use is at your own risk. Wiki is provided without warranty.
> Test the installation and restore a backup on a separate instance before migrating.
> [Requirements and risks](docs/operations/compatibility.md) · [MIT license](LICENSE)

## Wiki in action

The short preview shows a task card on a release checklist. In the full video,
Mia and Alex write a spec for a proposed feature, page tags. Alex uses the
revision history to find a missing test case in his next task.

<a href="docs/assets/readme/en/promo.mp4">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/en/demo-still.webp">
  <source media="(max-width: 540px)" srcset="docs/assets/readme/en/demo-small.webp">
  <img src="docs/assets/readme/en/demo.webp"
    alt="Open the full video. The preview shows DOC-24 on a release checklist.">
</picture>
</a>

<p>&nbsp;</p>

<p align="center">
  <a href="docs/features/README.md"><img src="docs/assets/readme/badges/catalog-en.svg"
    alt="Explore all features"></a><br>
  <a href="docs/assets/readme/en/promo.mp4">Watch the full promo video</a>
</p>

## Quick start

Start Docker with Compose 2.24+ on macOS or Linux. Run the [local preview][install]
from the repository root. Use test data only.

```bash
./wiki
```

1. In a private window, visit the address printed after `Open`
   (default [127.0.0.1:45881](http://127.0.0.1:45881)). Sign up and create a workspace and project.
2. In **Settings**, open **Plugins** under your workspace name and enable **Wiki**.
3. Return to the workspace, open **Wiki** in the sidebar, select the project
   and click [New page](docs/user/editor.md#write-and-arrange-blocks).

Stop with `./wiki stop`. [Backups and maintenance](docs/operations/maintenance.md)

## Under the hood

Tiptap 3 powers the block editor. Yjs syncs changes over authenticated HTTP
inside Kaneo. Wiki runs in the Kaneo process with its own PostgreSQL database.
[Optional S3-compatible storage](docs/operations/maintenance.md#storage) enables
attachments and ZIP export.
[How Wiki integrates with Kaneo](docs/decisions/host-integration.md)

The [interface](docs/user/editor.md#interface-language) follows each participant’s
Kaneo language preference. English and Russian are available.

## Ideas for the future of Wiki

**The following proposals are not available in the preview.**

### From meeting notes to a task

For a selected action item, **Create task** could open a draft with an assignee
and due date. After confirmation, Kaneo would create the task and Wiki would
insert its card. An optional AI tool could suggest wording.

![Concept for creating a task from meeting notes](docs/assets/readme/en/future-3.webp)

### From a task to a guide

After the backup check, you could turn the task description, checklist and
selected comments into a draft recovery guide, review the steps and link
the guide to the task.

![Concept for turning completed task DOC-25 into a draft guide](docs/assets/readme/en/future-4.webp)

### Documentation that follows a Git branch

A repository view could show documentation from a branch or commit.
You could suggest edits to a release guide in Wiki and send the reviewed
changes back through a pull request.

![Concept for switching Git branches and creating a PR](docs/assets/readme/en/future-2.webp)

### From first draft to publication

An optional editorial board could show each Wiki page as a card. Moving a
card to **In Review** could notify an editor to compare the draft with the
published version. Readers would still see the published page. Teams could
enable AI summaries of the changes.

![Concept for a page board with an optional AI summary](docs/assets/readme/en/future-1.webp)

### Client review

A temporary link could give a client access to a specific revision of a guide.
Internal notes and tasks would stay private to the team.

## Help shape Wiki

Read the [product principles](docs/product-principles.md),
[suggest a feature or report a bug](SUPPORT.md), or
[contribute translations and documentation](CONTRIBUTING.md).

[Source on GitHub][project] · [Kaneo plugin catalog][catalog] ·
[Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Support](SUPPORT.md) ·
[Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

[core]: https://github.com/usekaneo/kaneo/tree/main
[host]: https://github.com/usekaneo/kaneo/commit/ed9a40fb66dfc2a756e1023b294033dfd0b57017
[release]: https://github.com/usekaneo/kaneo/releases/tag/v2.52.0
[release53]: https://github.com/usekaneo/kaneo/releases/tag/v2.53.0
[install]: docs/operations/installation.md
[catalog]: https://kaneo.app/plugins
[project]: https://github.com/smkthat/kaneo-wiki
