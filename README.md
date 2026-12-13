<!--
---
title: "Wiki for Kaneo"
description: "Write project pages together, link live Kaneo tasks and review changes in context."
status: PREVIEW
version: "0.4.0"
date: "2026-12-14"
reason: "Introduce the bilingual feature gallery, release demos and host compatibility guide."
tags: [wiki, plugins]
---
-->

# <picture><img src="docs/assets/readme/badges/book.svg" width="30" alt=""></picture> Wiki for Kaneo

[![English](docs/assets/readme/badges/en-current.svg)](README.md)
[![Русский](docs/assets/readme/badges/ru.svg)](README.ru.md)

From a quick note to a shared knowledge base. Write together and review changes.

[![Experimental preview](docs/assets/readme/badges/preview.svg)](docs/operations/compatibility.md)
[![Plugin API v1](docs/assets/readme/badges/api.svg)](docs/decisions/host-integration.md)
[![MIT license](docs/assets/readme/badges/license.svg)](LICENSE)

[Highlights](#highlights) · [Use cases](#ways-to-use-wiki) ·
[Demo](#a-release-checklist-in-three-steps) · [Quick start](#quick-start) ·
[Under the hood](#under-the-hood) · [Ideas](#where-wiki-could-go-next) ·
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

## Highlights

[Cards](#kaneo-cards-that-fit-your-project) · [Editor](#build-a-page-one-block-at-a-time) ·
[Collaboration](#write-together-in-real-time) · [Review](#discuss-a-change-before-it-goes-live) ·
[Versions](#compare-any-two-revisions) · [Markdown](#move-between-blocks-and-markdown) ·
[Navigation](#find-a-page-from-your-project-or-task) ·
[Export](#take-the-page-and-its-files-with-you)

### Kaneo cards that fit your project

Mention tasks, pages, projects and people with `@`, link selected text or insert
a live card. Choose which fields appear on each card type, drag them into order
and preview the result. Open a task straight from the page to update it in Kaneo.

<details>
<summary>What can I customize?</summary>

Show a task’s assignee, status, dates, priority, labels, custom fields and
progress on subtasks or checklists. Hide descriptions and page excerpts or
limit them to two or three lines. Choose whether to keep details on completed tasks.
Project cards can show progress, pages can show the revision author and people
can show their role. Administrators set project defaults. Your
[personal preferences](docs/user/editor.md#card-display) stay in this browser.

</details>

![Task card settings and a preview of DOC-24](docs/assets/readme/en/highlight-1.webp)

### Build a page one block at a time

Type `/` or `\` at the start of a paragraph or click `+` to insert checklists,
callouts, collapsible sections, tables, highlighted code and LaTeX formulas.
Drag a block to move it or change its type in place. Select text for quick
formatting or use the pinned toolbar in full screen.

<details>
<summary>More editing tools</summary>

Resize columns, merge cells and add headers. Adjust fonts, spacing, alignment
and colors. Insert images, audio and video. Find and replace text with regular
expressions. Use the [keyboard controls](docs/user/editor.md#write-and-arrange-blocks)
to move blocks, open menus and format a selection.

</details>

![Block picker beside a release checklist](docs/assets/readme/en/highlight-2.webp)

### Write together in real time

See each other’s cursors and selections as you edit. Wiki saves changes
automatically and updates open pages for readers. If the connection drops,
keep the tab open while Wiki retries. Undo your own edits without undoing
a teammate’s work.

![Two authors editing a launch plan together](docs/assets/readme/en/highlight-3.webp)

### Discuss a change before it goes live

Start a thread on a sentence, a block or the whole page. Mention a teammate,
reply and resolve the discussion. Choose **Suggest changes** to submit edits
to text, formatting or entire blocks. Reviewers can accept or reject them
individually or in groups. Readers see a suggestion only after acceptance.

![A comment and a proposal to publish on Friday](docs/assets/readme/en/highlight-4.webp)

### Compare any two revisions

Step through changes to text, formatting, blocks and linked materials, or
compare the Markdown source. Administrators can restore a version with its
recorded files and links. Wiki adds a new revision and keeps earlier versions
and discussions.

![Revision 6 and revision 8 with a changed date and a new file](docs/assets/readme/en/highlight-5.webp)

### Move between blocks and Markdown

Switch between the visual editor and Markdown source in the same draft.
Standard Markdown covers headings, lists and links. Wiki directives preserve
richer blocks such as task cards when you switch back.

![One checklist in Markdown and the visual editor](docs/assets/readme/en/highlight-6.webp)

### Find a page from your project or task

Nest pages under parent sections. Search the project tree or jump to a
heading from the table of contents. Open a linked page from a Kaneo task.
Wiki checks the reader’s access before showing a card’s details.

![Release handbook selected in a nested page tree](docs/assets/readme/en/highlight-7.webp)

### Take the page and its files with you

Keep attachments, tasks and related documents alongside the page.
Download a ZIP with Markdown, files, links and a manifest, or just the
attachments. Uploads and ZIP exports require S3-compatible storage.

![The release handbook’s attachments and export options](docs/assets/readme/en/highlight-8.webp)

## Ways to use Wiki

<details open>
<summary>
<picture><img src="docs/assets/readme/badges/use-1.png" width="24" alt=""></picture>
Notes
</summary>

![A note with the formatting toolbar open](docs/assets/readme/en/use-1.webp)

Capture ideas on your own, then invite a teammate to keep writing on the same page.
[Block editor ↗](#build-a-page-one-block-at-a-time)

</details>

<details>
<summary>
<picture><img src="docs/assets/readme/badges/use-2.png" width="24" alt=""></picture>
Knowledge base
</summary>

![A support page and its attachments](docs/assets/readme/en/use-2.webp)

Give each recurring support question a page with the fix, screenshots and related tasks.
[Page hierarchy ↗](#find-a-page-from-your-project-or-task)

</details>

<details>
<summary>
<picture><img src="docs/assets/readme/badges/use-3.png" width="24" alt=""></picture>
Meeting notes
</summary>

![Two authors editing meeting notes](docs/assets/readme/en/use-3.webp)

Take notes together, mention owners and add the tasks you agreed to follow up on.
[Live editing ↗](#write-together-in-real-time)

</details>

<details>
<summary>
<picture><img src="docs/assets/readme/badges/use-4.png" width="24" alt=""></picture>
Technical docs
</summary>

![Commands in a versioned guide](docs/assets/readme/en/use-4.webp)

Document a recovery procedure with code and configuration tables.
Compare it with an earlier revision. [Version history ↗](#compare-any-two-revisions)

</details>

<details>
<summary>
<picture><img src="docs/assets/readme/badges/use-5.png" width="24" alt=""></picture>
Product development
</summary>

![DOC-24 in progress with three of five checklist items done](docs/assets/readme/en/use-5.webp)

Discuss a requirement next to a mockup and track progress through live task cards.
[Live cards ↗](#kaneo-cards-that-fit-your-project)

</details>

<details>
<summary>
<picture><img src="docs/assets/readme/badges/use-6.png" width="24" alt=""></picture>
Onboarding and training
</summary>

![A first-week checklist with a mentor](docs/assets/readme/en/use-6.webp)

Build a first-week guide with checklists, nested lessons and links to mentors.
[Page navigation ↗](#find-a-page-from-your-project-or-task)

</details>

<details>
<summary>
<picture><img src="docs/assets/readme/badges/use-7.png" width="24" alt=""></picture>
Team collaboration
</summary>

![Accepting a suggested date change](docs/assets/readme/en/use-7.webp)

Suggest edits to a shared brief and review them before they reach readers.
[Review suggestions ↗](#discuss-a-change-before-it-goes-live)

</details>

## A release checklist in three steps

Type `/` to open the block menu, insert task **DOC-24** and drag the card by
its grip below **Test the build**.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/readme/en/demo-still.webp">
  <source media="(max-width: 540px)" srcset="docs/assets/readme/en/demo-small.webp">
  <img src="docs/assets/readme/en/demo.webp" alt="Inserting and moving DOC-24 in the checklist">
</picture>

[Full animation](docs/assets/readme/en/demo.webp) ·
[Still frame](docs/assets/readme/en/demo-still.webp)

<details>
<summary>Edit the checklist together</summary>

One author sets the release date to June 19 while a teammate strikes through
~~Test the build~~. Both can see the saved changes.

[Watch two editors](docs/assets/readme/en/collaboration.webp) ·
[Still frame](docs/assets/readme/en/collaboration-still.webp)

</details>

<details>
<summary>Compare two versions before release</summary>

Open **History** with revision 3 selected, choose **Compare** and set
**Compare from** to revision 1. The release moved from Monday to Friday at 09:00.

[Watch the comparison](docs/assets/readme/en/comparison.webp) ·
[Still frame](docs/assets/readme/en/comparison-still.webp)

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

## Where Wiki could go next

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

### From meeting notes to tasks

We’re also exploring how to turn action items into tasks. Select the items
yourself or ask AI to find them in the notes. Check the wording and assignees
before creating tasks, then follow progress through live cards on the page.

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
