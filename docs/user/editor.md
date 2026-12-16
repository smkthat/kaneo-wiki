---
title: "Editing and reviewing Wiki pages"
description: "Navigate a project, write and review pages, export materials and recover drafts."
status: ACTIVE
version: "0.5.3"
date: "2026-12-16"
reason: "Locate the plugin under the workspace name and link to the new maintenance guide."
tags: [guide, wiki, plugins]
---

# Editing and reviewing Wiki pages

Open **Wiki** in the workspace menu and choose a project. You can also use
**Open project Wiki** in the command palette or open a linked page from
a task. Use **Edit** to publish as you work.
Choose **Suggest changes** first if someone should review your edits before
readers see them. Starting a suggestion cannot hide changes already saved.

Project readers can read pages and browse history. Members who can update
tasks in the project can also write, comment and decide suggestions.
Administrators manage access in Kaneo and can restore a version in projects
they can read. See the [permission checks](../operations/maintenance.md#access).

## Navigation and links

The pages panel is 240 px wide by default. On desktop, drag the panel divider
or use the arrow keys to resize it. Double-click the divider to reset it.
Use the round **Hide pages** button on the divider to collapse the panel.
When the panel is hidden, **Show pages** sits on the left border of the
workspace and restores the previous width. The browser remembers both settings
per user and workspace. On mobile, the **Pages** button opens a drawer on the
left. The button in the tree header collapses or expands all nested branches.

**Materials** appears in the table of contents even when the page has no
headings. Select it to reach the tasks, documents and attachments for this
page. The table of contents highlights your position as you scroll.

### Link a task

To make this page appear under **Linked Wiki pages** in a task, choose
`+` in **Linked tasks**, select a task from this project and choose **Link**.
The picker omits tasks already linked to this page. Choose **Unlink** to
remove the connection. The task and any [cards in the text](#references-and-media)
stay in place. Inserting a card or typing a mention alone leaves the task’s
list of pages unchanged.

### Link a document

Choose `+` in **Related documents** and enter a name and URL. Use an
internal path starting with a single `/` or an HTTP(S) URL without credentials.
Each page accepts up to 100 distinct document URLs. External links open in
a new tab. Wiki stores the links with the page, separately from its Markdown.
The server does not fetch external documents. Removing a link leaves the
document and any inline links intact.

### Export materials

**Export ZIP** in the page menu includes Markdown and the available attachments
referenced in the page body. Check `skipped` in `manifest.json` for referenced
files the export could not include. For pages with related documents, Wiki appends a
**Related documents** list to the exported Markdown and writes the links
to the page’s `relatedDocuments` entry in the manifest. The saved source
stays unchanged. Manual task links are absent from this list and manifest.

To attach a file to a saved page, choose **Edit**, then `+` in **Attachments**.
**Download attachments ZIP** also includes uploads without links in the page
body. The button is disabled when the list is empty.

Check **Files skipped** after either download. Wiki skips unreadable files and
attachments over the [5 MiB export limit](../operations/maintenance.md#storage).
The attachments-only ZIP has no manifest. If you still have read access, try
downloading any skipped files individually from **Attachments**.

## Interface language

Choose **Settings → Preferences → Language** in Kaneo. Wiki uses your
account preference for navigation, editing tools, review, history, dates
and counters. Russian and English are available. Other languages fall
back to English. The block menu also accepts English command names in
the Russian interface.

Each collaborator can use a different language on the same page. Changing
the language preserves titles, Markdown, comments, file names and revision
history. Project names and custom status values stay as supplied by Kaneo.

## Write and arrange blocks

Create a **New page**, give it a title and choose **Save** before adding
files or inviting others to edit. The title occupies H1. Use H2 through H6
for sections. Existing H1 blocks are preserved. **On this page** jumps to
headings and materials.

Use Ctrl on Windows or Linux and Command on macOS for `Mod`. The shortcuts
below apply while focus is in the editor.

- Type `\` or `/` at the start of a paragraph and filter by name. Use the
  arrow keys, Enter and Escape to navigate, choose or dismiss a command.
  **Insert block** opens the picker. The side `+` inserts below the block.
- Drag the grip to reorder blocks or open **Current block actions** in the
  toolbar. Use **Move up** and **Move down** with a keyboard or touch.
  The menu also offers **Turn into…**, **Duplicate** and **Delete block**.
  Moving a top-level list or table moves the whole block.
- Choose **Enter full screen** to use the whole window for the page.
  While reading, look at the right end of the page details row. This control
  is available even with read-only access. While editing, use the button at
  the right edge of the formatting toolbar. Choose **Exit full screen** or
  press Escape to return. Open menus and dialogs handle Escape first.
  Your selection and undo history stay intact.
- Select text for the floating toolbar. Press `Alt+F10` for the sticky toolbar
  or table controls and Escape to return. Use **Style and color** to change
  alignment, font, sizing, spacing and colors, add superscript, subscript or
  ruby annotations, show invisible characters or clear formatting.
- Use `Mod+K` for a link and `Mod+F` for find and replace. Search supports
  case, whole words and regular expressions. Use **Undo** and **Redo** for
  your own live edits.
- Insert lists, tasks, quotes, callouts, collapsible sections, dividers,
  emoji, code or inline and block LaTeX. Pick a language in a code block.
  In a table, insert or remove rows and columns, toggle headers, resize
  columns or merge and split cells.
- In **Edit**, click a checkbox or focus it and press Space. Each item has
  its own state. Checking a parent leaves open subitems unchecked and
  readable. In reading mode, checkboxes are disabled.

Wiki preserves rich selections when the clipboard retains its validated
Wiki data. External HTML falls back to plain text. Use
[Markdown source](#markdown-source) to paste a complete Markdown document.

## References and media

Type `@` to mention a page, task, project or user. For other displays choose
a card in **Insert block** or select text and choose **Link to Kaneo**.
Pick **Inline reference**, **Mention**, **Text link** or **Block card**.
Use **Change reference display** to switch later. A text link keeps your
wording. Search covers pages and tasks in this project and the projects and
members available to you in this workspace.

References resolve with the viewer's permissions. A task card shows current
details and opens Kaneo's task view for edits. An unavailable target may
have been deleted or restricted. Text you write yourself remains visible to
page readers. To find the page from the task, [link the task](#link-a-task).

Paste or drop files into a saved page, or choose **Upload file**. Supported
Wiki attachments can preview immediately. Files require configured storage
and uploads are limited to 5 MiB each. For remote images, audio, video,
YouTube, Twitch and embeds, check the domain before choosing **Load**.
Loading contacts that host. A site may block playback or embedding. Use the
external link to open it separately.

## Card display

Use **Card display** in the article toolbar to choose a card type and toggle
its fields. Choose **All settings** to arrange them. The gear next to the
project picker opens the same settings. In **Settings**, select **Plugins**
under the workspace name. The Wiki panel lets you choose an accessible project.

- Drag the dots with a mouse or finger. Swipe outside the handle to scroll.
  Tap the dots for move options, or focus them and press an arrow, Home or
  End. Escape cancels a drag. Hidden fields keep their positions.
- Choose hidden, two lines or three lines for descriptions and page excerpts.
  The name and excerpt stay together. The preview uses sample values.
- Tasks show up to two labels and two selected custom fields with values.
  Each group has its own **+N** list. Switch the preview to **Completed** to
  check whether your secondary fields will remain visible after completion.
  Open the task in Kaneo to change its values. Wiki checks for updates on focus
  and every 30 seconds while the tab is active.
- Personal changes apply immediately across tabs in this browser. Each user,
  workspace and project has separate preferences. If browser storage is
  blocked, changes last until reload. Reset an individual field, the order,
  or the current type to inherit the project settings again.
- Administrators can open **Card defaults** and choose **Save** to change
  the project's starting view. Reset here stages the built-in settings.
  Readers keep their overrides. If someone saved first, review your draft
  before choosing **Reload**, which discards it and loads the latest version.

Card layout leaves the article, its history, Markdown and exports unchanged.
The viewer's permissions still control the data shown. Only authorized
same-origin avatars load automatically. Other profiles use initials.

## Live editing and recovery

**Edit** on a saved, supported page opens a shared session. Other editors'
selections and cursors appear as they work. Open pages refresh automatically to
show the latest saved revision. Wait for **Saved** or choose **Done** to
finish saving. If two people rename the page, compare the titles and choose
**Use saved title** or **Keep my title**.

- **Offline · retrying** keeps retrying while the tab stays open. Use
  **Retry** after reconnecting. Pending changes are held in memory. Closing
  or reloading the tab can lose them.
- **Page replaced** means the shared session changed, for example after a
  restore. A clean session can reopen automatically. With pending edits, use
  **Download draft** before leaving. Reopen the current page and reapply
  only the changes still needed.
- **Access changed** or **Save rejected** means the server did not accept
  the save. Download the draft and check permissions, size and formatting.
  The draft contains the Markdown body. Save the title separately. If you
  still have read access, [download saved attachments](#export-materials)
  and check **Files skipped** before leaving.

## Markdown source

Choose **Markdown** to finish pending live saves and switch to manual
editing. The **Visual editor** and **Markdown source** tabs share this
draft. Choose **Save** to publish it. Saving a replacement body restarts
live editing. If another revision intervened, use **Show the latest saved
revision** and compare it with your draft. **Review draft against revision**
keeps locally edited fields and refreshes untouched ones. Merge concurrent
changes to the same field yourself before saving.

Wiki retains the original source while the document is unchanged. After
edits it writes ordinary Markdown wherever parsing it recreates the same
content and formatting. A standalone `:::wiki` line carries a single block
as JSON when Markdown alone would lose information. Leave a blank line on
each side. For example, this inserts an empty callout.

```markdown
:::wiki {"type":"wikiCallout","content":[{"type":"paragraph"}]}
```

Preserve generated `:::wiki break` separators between blocks that Markdown
would combine. Keep generated `[asset](<…>)` destinations inside directives
intact so exports can rewrite them. Use a fenced code block to show literal
directives. Wiki checks the schema, attributes and URLs before rendering.
Raw HTML, reference-style link definitions and unsupported directives may
leave a page in source mode. Some formatting on atomic nodes also requires
manual saving. Preserve the original before converting legacy content.

## Comments and suggestions

The review tools are independent Wiki features. Ordinary typing in a live
page publishes directly. Reviewers can see proposals and discussions.
Use the checklist icon on the right of the page details to open **Review**.
A dot indicates open comments or pending suggestions. Hover for the count.
Read-only users see the published page.

1. Select text or a block and choose **Comment** or press `Mod+Alt+M`.
   Clear the selection to comment on the page. Use `@` to mention a member.
   Post with **Post comment** or `Mod+Enter`. In **Review → Comments**,
   reply, resolve, reopen or filter threads. Edit or delete your own comments.
   The thread author can delete the whole discussion only when all remaining
   comments are theirs. Resolve a discussion to keep other authors' replies.
   Threads can overlap. **Text removed** keeps the discussion accessible
   after its target disappears.
2. Choose **Suggest changes** to work on a separate copy of the page body.
   Edit text, formatting or blocks, use **Preview changes**, add an optional
   note and choose **Send suggestions**. The proposal excludes title and
   material changes. Use **Keep all edits in one suggestion** for a single
   decision. Wiki can otherwise split independent top-level block changes.
   Large changes and changes to the block count stay together.
3. In **Review → Suggestions**, filter by author or status, inspect changes
   and discuss a proposal. Select text before opening review to narrow the
   list with **In selection**. Accept or reject one suggestion or select a
   group for a decision. A batch can include up to 100 proposals.
4. If the page changed, use **Check published changes** and review the new
   revision before deciding. Conflicting edits may need a new proposal.
   **Suggest an alternative** opens a new draft. Acceptance publishes a new
   revision. Rejection leaves the page unchanged.

## History and restore

Open **History** and select a revision to preview it. Use **Load older
revisions** as needed. Choose **Compare**, set **Compare from** and select
the other revision in the list. **Swap revisions** reverses the comparison.
Inspect title, text, formatting, block structure and materials. Step through
changes or choose **Compare Markdown source**. Browsing leaves the saved
page unchanged.

To restore, select the desired older revision, choose **Restore this
revision** and verify both revision numbers before confirming. A changed
current version requires another review. Restoration adds a revision and
preserves prior versions and discussions. Live editors may need to reopen
the page.

Restoration includes attachment membership, manual task links and related
documents where recorded. Task details and external documents remain live.
Unlinking a file can break current body links. Earlier revisions keep their
files. At upgrade or import, only the then-current revision has known
materials. Restoring an older revision with no recorded material history
leaves current materials in place. A recorded empty set restores no links
or attachments.

## Related documents

- [Documentation index](../README.md) lists all Wiki guides.
- [Access](../operations/maintenance.md#access) explains which Kaneo rights
  control editing, review and recovery.
- [Storage](../operations/maintenance.md#storage) explains file size limits
  and how an administrator enables attachments and ZIP export.
- [Legacy migration](../operations/migration.md) covers importing older pages.
