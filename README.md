<!-- markdownlint-disable-next-line MD041 -->
<p align="center">
  <a href="README.md"><img src="docs/assets/readme/badges/en-current.svg"
    alt="English"></a><a href="README.ru.md"><img src="docs/assets/readme/badges/ru.svg"
    alt="Русский"></a>
</p>

# <picture><img src="docs/assets/readme/badges/book.svg" width="30" alt=""></picture> Wiki for Kaneo

Wiki is an optional plugin for Kaneo. Record team decisions, write guides together
and add task cards that show the latest status right on the page.

[![Experimental preview](docs/assets/readme/badges/preview.svg)](docs/operations/compatibility.md)
[![Plugin API v1](docs/assets/readme/badges/api.svg)](docs/decisions/host-integration.md)
[![MIT license](docs/assets/readme/badges/license.svg)](LICENSE)

[Demo](#wiki-in-action) · [Use cases](#ways-to-use-wiki) · [Quick start](#quick-start) ·
[Under the hood](#under-the-hood) · [Ideas](#ideas-for-the-future-of-wiki) ·
[Contribute](#help-shape-wiki)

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

<a href="docs/assets/readme/en/promo.mp4?raw=true">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/en/demo-still.webp">
  <source media="(max-width: 540px)" srcset="docs/assets/readme/en/demo-small.webp">
  <img src="docs/assets/readme/en/demo.webp"
    alt="Open the full video. The preview shows DOC-24 on a release checklist.">
</picture>
</a>

[Watch the full video (2:12, MP4)](docs/assets/readme/en/promo.mp4?raw=true)

## Ways to use Wiki

<table>
<tr>
<td width="50%" valign="top">

![DOC-24 is assigned to MK, in progress and due June 19](docs/assets/readme/en/use-5.webp)

**[Docs and tasks&#8239;↗](docs/user/editor.md#references-and-media)**

Add a task card to a guide to see its status and due date. Select the card
to open the task in Kaneo.

</td>
<td width="50%" valign="top">

![Two authors editing meeting notes](docs/assets/readme/en/use-3.webp)

**[Meeting notes&#8239;↗](docs/user/editor.md#live-editing-and-recovery)**

Take notes together. Mention the owner with `@` and place the Kaneo task
next to the decision that prompted it.

</td>
</tr>
<tr>
<td width="50%" valign="top">

![Commands in a versioned guide](docs/assets/readme/en/use-4.webp)

**[Technical documen&shy;tation&#8239;↗](docs/user/editor.md#markdown-source)**

Write in Markdown or build a page with blocks. Add code with syntax highlighting,
equations and tables.

</td>
<td width="50%" valign="top">

![A support page and its attachments](docs/assets/readme/en/use-2.webp)

**[Project knowledge base&#8239;↗](docs/user/editor.md#navigation-and-links)**

Group guides by topic. Search the page tree for a guide, then jump to the
step you need from its table of contents.

</td>
</tr>
<tr>
<td width="50%" valign="top">

![Accepting a suggested date change](docs/assets/readme/en/use-7.webp)

**[Peer review&#8239;↗](docs/user/editor.md#comments-and-suggestions)**

Suggest a change and discuss it with the author. Readers see the edit once it’s
accepted. Compare revisions in the page history.

</td>
<td width="50%" valign="top">

![A first-week checklist with a mentor](docs/assets/readme/en/use-6.webp)

**[On&shy;boarding&#8239;↗](docs/user/editor.md#references-and-media)**

Give new teammates a first-week checklist with links to guides and a card
for their mentor.

</td>
</tr>
<tr>
<td width="50%" valign="top">

![A note with the formatting toolbar open](docs/assets/readme/en/use-1.webp)

**[Personal notes&#8239;↗](docs/user/editor.md#write-and-arrange-blocks)**

Jot down an idea or make your own checklist on a project page.
Anyone with read access to the project can see the notes too.

</td>
<td width="50%" valign="top">

![The release handbook’s attachments and export options](docs/assets/readme/en/highlight-8.webp)

**[Handing work over&#8239;↗](docs/user/editor.md#export-materials)**

Export a ZIP with the guide’s Markdown, available attachments referenced in
the text and links to related documents.

</td>
</tr>
</table>

<details>
<summary>Explore all tools</summary>

[Page tree](docs/user/editor.md#navigation-and-links) ·
[Link a task](docs/user/editor.md#link-a-task) ·
[Editor](docs/user/editor.md#write-and-arrange-blocks) ·
[Attachments and mentions](docs/user/editor.md#references-and-media) ·
[Card display](docs/user/editor.md#card-display) ·
[Collaboration](docs/user/editor.md#live-editing-and-recovery) ·
[Page labels](docs/user/editor.md#page-labels) · [Markdown](docs/user/editor.md#markdown-source) ·
[Comments and suggestions](docs/user/editor.md#comments-and-suggestions) ·
[History and restore](docs/user/editor.md#history-and-restore)

</details>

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

<!-- Temporary branch protection verification. -->
