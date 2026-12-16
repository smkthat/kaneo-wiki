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
> We tested [Kaneo commit 91e5d74f][host]. Releases [v2.52.0][release] and
> [v2.53.0][release53] cannot load Wiki.
>
> Production use is at your own risk. Wiki is provided without warranty.
> Test the installation and restore a backup on a separate instance before migrating.
> [Requirements and risks](docs/operations/compatibility.md) · [MIT license](LICENSE)

## Wiki in action

The short preview shows a live task card. Open the full video to see Mia and Alex
write a spec for a proposed feature, page tags. When Alex starts the next task,
one change in the spec helps him spot a missing test case.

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
[Markdown](docs/user/editor.md#markdown-source) ·
[Comments and suggestions](docs/user/editor.md#comments-and-suggestions) ·
[History and restore](docs/user/editor.md#history-and-restore)

</details>

## Quick start

Start Docker with Compose 2.24+ on macOS or Linux. Run the [local preview][install]
from the repository root.

```bash
./wiki
```

1. After `Open` appears, visit [Kaneo](http://127.0.0.1:45881) in a private window.
   Sign up and create a workspace and project.
2. In **Settings**, open **Plugins** under your workspace name and enable **Wiki**.
3. Return to the workspace, open **Wiki** in the sidebar, select the project
   and click [New page](docs/user/editor.md#write-and-arrange-blocks).

Stop with `./wiki stop`. [Backups and maintenance](docs/operations/maintenance.md)

## Under the hood

Tiptap 3 powers the block editor. Yjs syncs changes over authenticated HTTP
inside Kaneo. Wiki runs in the Kaneo process with its own PostgreSQL database.
S3-compatible storage enables attachments and ZIP export.
[How Wiki integrates with Kaneo](docs/decisions/host-integration.md)

The [interface](docs/user/editor.md#interface-language) follows each participant’s
Kaneo language preference. English and Russian are available.

## Ideas for the future of Wiki

**Ideas under consideration.** These features are not available in the preview.
We’d love to hear which of them would help you most.

### From meeting notes to a task

The team agrees to check a backup. Imagine selecting the action item in the
meeting notes, choosing **Create task** and checking the assignee and due date.
Once you confirm, Kaneo creates the task and its card appears in the notes.

You could also ask AI to suggest wording based on the selected text.

![Concept for creating a task from meeting notes](docs/assets/readme/en/future-3.webp)

### From a task to a guide

Once the backup check is complete, you could turn the task description, checklist
items and selected comments into a draft recovery guide. Review the steps and
save the page with a link to the original task.

![Concept for turning completed task DOC-25 into a draft guide](docs/assets/readme/en/future-4.webp)

### Documentation that follows a Git branch

A separate repository view could build docs from the files at a branch or
commit. Switch versions to see the instructions for a specific release,
suggest edits in Wiki and send the reviewed changes back through a pull request.

![Concept for switching Git branches and creating a PR](docs/assets/readme/en/future-2.webp)

### From first draft to publication

Teams that want to see which articles are ready for review could turn on
an optional editorial board. It would show the same pages as the Wiki tree,
each as a card.

Imagine dragging a page card into **In Review**, just as you would on Kaneo’s
task board. The editor opens the card and compares the draft with the published
version to see what changed. Readers keep seeing the latest published version
throughout the review.

Teams could also set up a rule to notify the editor and optionally enable AI
to summarize the changes.

![Concept for a page board with an optional AI summary](docs/assets/readme/en/future-1.webp)

### Client review

A temporary link could give a client access to a specific revision of a guide.
Internal notes and tasks would stay private to the team.

## Help shape Wiki

Read the [product principles](docs/product-principles.md) we use to evaluate ideas.
[Suggest a feature or report a bug](SUPPORT.md),
help translate the interface or [improve the docs](CONTRIBUTING.md). We’d love to
hear from you, even if you’ve never opened a pull request.

One of our goals is to get Wiki listed in the [official Kaneo plugin catalog][catalog]
so more teams can discover it.

If Wiki has helped you or you like the idea, **[give it a star on GitHub][project]**.
It’s a simple way to support the project and its author ❤️

[Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md) · [Support](SUPPORT.md) ·
[Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [MIT license](LICENSE)

[host]: https://github.com/usekaneo/kaneo/commit/91e5d74fee1be5693c86c91e1328d32a2369b928
[release]: https://github.com/usekaneo/kaneo/releases/tag/v2.52.0
[release53]: https://github.com/usekaneo/kaneo/releases/tag/v2.53.0
[install]: docs/operations/installation.md
[catalog]: https://kaneo.app/plugins
[project]: https://github.com/smkthat/kaneo-wiki
