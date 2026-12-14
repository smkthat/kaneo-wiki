<!--
---
title: "Wiki for Kaneo"
description: "Write project pages together, link live Kaneo tasks and review changes in context."
status: PREVIEW
version: "0.5.0"
date: "2026-12-14"
reason: "Introduce the English tour, illustrated use cases and tool index."
tags: [wiki, plugins]
---
-->

<!-- markdownlint-disable-next-line MD041 -->
<p align="center">
  <a href="README.md"><img src="docs/assets/readme/badges/en-current.svg"
    alt="English"></a><a href="README.ru.md"><img src="docs/assets/readme/badges/ru.svg"
    alt="Русский"></a>
</p>

# <picture><img src="docs/assets/readme/badges/book.svg" width="30" alt=""></picture> Wiki for Kaneo

From a quick note to a shared knowledge base. Write together and review changes.

[![Experimental preview](docs/assets/readme/badges/preview.svg)](docs/operations/compatibility.md)
[![Plugin API v1](docs/assets/readme/badges/api.svg)](docs/decisions/host-integration.md)
[![MIT license](docs/assets/readme/badges/license.svg)](LICENSE)

[Demo](#wiki-in-action) · [Use cases](#ways-to-use-wiki) · [Quick start](#quick-start) ·
[Under the hood](#under-the-hood) · [Ideas](#ideas-for-the-future-of-wiki) ·
[Contribute](#help-shape-wiki)

![Wiki in Kaneo with a release handbook open in the project tree](docs/assets/readme/en/cover.webp)

> [!WARNING]
> **Experimental preview · Wiki cannot run on [Kaneo v2.52.0][release].**
> That release lacks Plugin Host, the component that loads external plugins.
> We tested Wiki on a build from [Kaneo commit 91e5d74f][host].
>
> Production use is at your own risk. Wiki is provided without warranty.
> Test the installation and restore a backup on a separate instance before migrating.
> [Requirements and risks](docs/operations/compatibility.md) · [MIT license](LICENSE)

## Wiki in action

Follow a team preparing a release, from the first checklist item to checking the
release date in the page history.

<a href="docs/assets/readme/en/promo.mp4?raw=true">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/en/demo-still.webp">
  <source media="(max-width: 540px)" srcset="docs/assets/readme/en/demo-small.webp">
  <img src="docs/assets/readme/en/demo.webp"
    alt="Watch the tour. A teammate adds task DOC-24 to the release checklist.">
</picture>
</a>

[Watch the full tour · 38 s](docs/assets/readme/en/promo.mp4?raw=true) ·
[Still frame](docs/assets/readme/en/demo-still.webp)

## Ways to use Wiki

<table>
<tr>
<td width="50%" valign="top">

![A note with the formatting toolbar open](docs/assets/readme/en/use-1.webp)

**[Personal notes&#8239;↗](docs/user/editor.md#write-and-arrange-blocks)**

Capture an idea, highlight what matters and add a checklist. Fold away the details
until you need them.

</td>
<td width="50%" valign="top">

![Two authors editing meeting notes](docs/assets/readme/en/use-3.webp)

**[Meeting notes&#8239;↗](docs/user/editor.md#live-editing-and-recovery)**

Take notes together. Mention owners with `@` and put each task next to the decision
that prompted it.

</td>
</tr>
<tr>
<td width="50%" valign="top">

![A support page and its attachments](docs/assets/readme/en/use-2.webp)

**[Knowledge base&#8239;↗](docs/user/editor.md#navigation-and-links)**

Organize guides into sections. Search the page tree for a guide, then jump to the
answer from its table of contents.

</td>
<td width="50%" valign="top">

![A first-week checklist with a mentor](docs/assets/readme/en/use-6.webp)

**[On&shy;boarding&#8239;↗](docs/user/editor.md#references-and-media)**

Turn the first week into a series of nested lessons. Add a mentor’s profile card
beside the exercises.

</td>
</tr>
<tr>
<td width="50%" valign="top">

![DOC-24 in progress with three of five checklist items done](docs/assets/readme/en/use-5.webp)

**[Product develop&shy;ment&#8239;↗](docs/user/editor.md#card-display)**

Keep tasks next to requirements. Choose which fields to show on each card and arrange
the status, due date, assignee and labels in the order you prefer.

</td>
<td width="50%" valign="top">

![Commands in a versioned guide](docs/assets/readme/en/use-4.webp)

**[Technical documen&shy;tation&#8239;↗](docs/user/editor.md#markdown-source)**

Write in Markdown or build a page with blocks. Add code with syntax highlighting,
equations and tables.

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

![The release handbook’s attachments and export options](docs/assets/readme/en/highlight-8.webp)

**[Handing work over&#8239;↗](docs/user/editor.md#navigation-and-links)**

Share an article with its files and links. Wiki packages the Markdown, attachments and
a list of related materials in a single ZIP file.

</td>
</tr>
</table>

<details>
<summary>Explore all tools</summary>

[Page tree](docs/user/editor.md#navigation-and-links) ·
[Editor](docs/user/editor.md#write-and-arrange-blocks) ·
[Attachments and mentions](docs/user/editor.md#references-and-media) ·
[Card display](docs/user/editor.md#card-display) ·
[Collaboration](docs/user/editor.md#live-editing-and-recovery) ·
[Markdown](docs/user/editor.md#markdown-source) ·
[Comments and suggestions](docs/user/editor.md#comments-and-suggestions) ·
[History and restore](docs/user/editor.md#history-and-restore)

</details>

## Quick start

- **Use Wiki.** Open Wiki in Kaneo, select a project and
  [create a page](docs/user/editor.md#write-and-arrange-blocks).
- **Install Wiki.** Check [host compatibility](docs/operations/compatibility.md)
  and the [operator guide](docs/operations/installation.md) before choosing a build
  or migrating data.
- **Develop locally.** Follow [setup](docs/development/setup.md#build).
  Run `make install` for dependencies and `make check` to verify your checkout.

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

### From first draft to publication

Imagine moving a guide to review on a board of pages. A rule notifies the
editor. If you enable AI, it also drafts a summary of the changes for the
editor to check. Readers keep seeing the last approved version until the
next one is ready.

![Concept for a page board with an optional AI summary](docs/assets/readme/en/future-1.webp)

A client could review just the agreed version through a temporary link,
without access to internal notes or tasks.

### Documentation that follows a Git branch

A separate repository view could build docs from the files at a branch or
commit. Switch versions to see the instructions for a specific release,
suggest edits in Wiki and send the reviewed changes back through a pull request.

![Concept for switching Git branches and creating a PR](docs/assets/readme/en/future-2.webp)

### From meeting notes to a task

*Concept only. AI tools are not available in the preview.*

The team agrees to check a backup. Imagine highlighting the action item in the meeting
notes and choosing **Create task** from the AI menu. Wiki suggests a title, an
assignee and a due date. You review the draft and confirm it. A live task card appears
in the notes.

![Concept for creating a task from selected text](docs/assets/readme/en/future-3.webp)

**From a task to a guide.** Once you’ve checked the backup, you could turn the task
description, checklist and selected comments into a draft page. AI would put the steps
in order and flag missing details. You could then edit the guide, choose where to save
it in Wiki and link it back to the original task.

## Help shape Wiki

What would make Wiki more useful to your team? [Suggest a feature or report a bug](SUPPORT.md),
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
[catalog]: https://kaneo.app/plugins
[project]: https://github.com/smkthat/kaneo-plugins
