---
title: "Editing and reviewing Wiki pages"
description: "Navigate a project, write and review pages, export materials and recover drafts."
status: ACTIVE
version: "0.9.3"
date: "2026-12-27"
reason: "Explain retained quotes and available discussion actions when an old target requires verification."
tags: [guide, wiki, plugins]
---

# Editing and reviewing Wiki pages

Open **Wiki** in the workspace menu. Choose a project below the welcome message
or from the sidebar. You can also use
**Open project Wiki** in the command palette or follow a link from a task.
**Edit** publishes live changes as you work. Choose **Suggest changes** before
typing if you want a review first. Earlier saves stay visible.

Project readers can browse pages and history. Readers who can update project
tasks can also edit, comment and accept or reject suggestions. Restoring a
revision requires permission to manage workspace settings and read the project.
See [access in Kaneo](../operations/maintenance.md#access).

## Navigation and links

Use **Search pages** to find text in page titles and bodies in this project.
Clear the search to return to the tree. The button in the tree header collapses
or expands all branches. When opening Wiki, choose a project below the
documentation prompt or in the sidebar. On screens up to 390 px wide, the
reader opens on **Page**. Switch to **Materials** for documents, linked tasks
and attachments. The tree icon at the right of that toolbar opens **Pages**.
When the page tree opens as a drawer, it fills the screen. Scroll the tree and
use **Close** or press Escape to return. On larger screens, materials appear
below the article.

On desktop, drag the divider or use the arrow keys to resize the panel.
Double-click to reset it to 240 px. **Hide pages** collapses the panel.
**Show pages** on the left restores its width. The browser remembers both
settings per user and workspace.

In **Page actions**, editors can choose **New child page** or **Move page**.
**Move to trash** includes the page’s subpages. To recover the branch,
open **Trash** and choose **Restore**. If the parent is also in the trash,
restore it first or choose **Restore to project root**.
When the restored page opens, focus moves to its heading. If you already
left Trash, the completed restore keeps you on your current page.

**On this page** highlights your position as you scroll. Choose **Materials**
to reach tasks, documents and attachments, even on a page without headings.
Populated sections also appear as children of **Materials**. Selecting one opens
the section and moves focus to its heading. Select a section heading to toggle
it, or use the icon beside **Materials** to collapse all sections when any are
open and expand them when all are closed. A section stays open while loading
or showing a retry action. Its toggle becomes available once the list loads.

### Page labels

When editing, choose **Add labels** below the page title, or open the picker
using the selected labels. Search for a project label and select it to add it.
Select it again to remove it. To create a label, enter a new name, choose
**Create**, then choose Stone, another preset or a custom color. Choose **Done**
in the live editor or **Save** in the page form to save your assignments.
Names ignore case and outer spaces.
If someone renames or deletes a label you just selected, open the picker,
deselect the old label and choose the current entry before saving. This
prevents a different label with the old name from taking its place.

In **Pages**, press Tab from **Search pages** to browse the suggested labels.
Press Enter to select one or Escape to dismiss the list. Choosing or removing
a label returns focus to search. Tab past the filters to reach the page tree
and **Trash**.

Choose labels in **Search pages** to filter by them. Add text to narrow the
results further. Choosing a label preserves the search text unless it matches that label
exactly (ignoring case and outer spaces). When a selected label is deleted, it drops
out of the filter after the directory refreshes. With two or more selected labels, **Any** matches
at least one and **All** requires every selection. A filter accepts up to 110 label IDs (UUIDs).
Remove one to select another. **Reset filters** clears both inputs. Open results
and directory counts refresh when another editor changes assignments. If you lose
project access, Wiki closes the directory and hides its results. Leave the tab
open to resume on the same page when project access returns.

Open project Wiki settings and choose **Labels**. The page count opens the list
of visible pages. Renaming a label keeps its ID. Removing a label from the
directory updates all assigned pages, including trash. If another administrator
changes the label or its assignments, review the latest name, color and affected
page count before confirming again. Earlier revisions keep their source.

A leading YAML mapping exchanges names through `tags: [Docs, Ops]`. Markdown
creates missing names with the Stone color. Assignment changes require page
write access and `label:update`. New names also require `label:create`.
Deleting a directory entry requires page write access and `label:delete`.
See [History and restore](#history-and-restore) for historical labels.

Wiki retains comments, unrelated fields and body text when it can identify a
safe edit. Edit unsupported syntax in Markdown. Keep a copy of the full draft
when a save or a collaboration update is refused.

### Link a task

Saving a task card, inline reference, mention or linked text adds the task to
**Linked tasks** and the article to **Linked Wiki pages**. Select the title to
open the task. Select the count to highlight its first occurrence. Previous
and next wrap around. The finder opens collapsed blocks that contain the match.
Typing elsewhere in the article updates the matches without scrolling back.
Escape closes the finder and returns focus to the count. In a task, the page name opens the article and the
count jumps to the first occurrence. If the connection drops while loading task
details, choose **Try again** in the affected row.

Use the pin to keep a task linked after removing its last mention. Use **+**
to link another readable task. Manual links appear first, ordered by task ID.
Other tasks follow in article order. Unpinning leaves the text intact.
Wait for the current link request to finish before submitting another.
A text link to a task counts once even when some words inside it are formatted.
A link whose entire label is inline code, code examples and unsupported source
contribute no automatic links.

### Link a document

In **Related documents**, choose `+`, enter a name and URL, then choose **Link**.
While Wiki removes a document link, adding a new one is unavailable.
Use an internal path starting with a single `/` or an HTTP(S) URL without credentials.
Each page accepts up to 100 distinct document URLs. External links open in
a new tab. Wiki stores the links with the page, separately from its Markdown.
Related pages and tasks each occupy one line. An accessible Wiki page shows
its title and last update date. Tasks show the ticket ID, priority, title and
due date when available. The magnifier counts occurrences in the article.
The pin controls whether the task stays linked independently of those occurrences.
The server does not fetch external documents. Removing a link leaves the
document and any inline links intact.

### Export materials

Both downloads require [file storage](../operations/maintenance.md#storage).
Editors can attach a file from `+` in **Attachments** on a saved page.
Each attachment row shows the filename, MIME type and file size. Select the
filename to download the file. If the browser blocks the download window,
use **Download** in the current view. In the editor, choose **Insert link** to
reference the file in the page body.

- **Page actions → Export ZIP** includes Markdown and available attachments
  referenced in the body. Wiki appends **Related documents** links to the
  exported Markdown and records them in `pages[].relatedDocuments` in
  `manifest.json`. Manual task links appear in neither list. The saved source
  stays unchanged. Check `skipped` in the manifest for missing files.
- **Download attachments ZIP** in **Attachments** includes available files
  even without links in the body. It has no manifest. The button is disabled
  when the file list is empty.

Check **Files skipped** after either download. Wiki skips unreadable files and
attachments over 5 MiB. If you still have read access, try downloading skipped
files individually from **Attachments**.

## Interface language

Choose **Settings → Preferences → Language** in Kaneo. Wiki uses your
account preference for navigation, editing tools, review, history, dates
and counters. Russian and English are available. Other languages fall
back to English. The block menu also accepts English command names in
the Russian interface.

Each collaborator can use a different language. Page content, comments,
file names, revisions, project names and custom statuses stay unchanged.

## Write and arrange blocks

Create a **New page**, give it a title and choose **Save** before adding
files or inviting others to edit. The title occupies H1. Use H2 through H6
for sections. Existing H1 blocks are preserved.

Use Ctrl on Windows or Linux and Command on macOS for `Mod`. The shortcuts
below apply while focus is in the editor.

- Type `\` or `/` at the start of a paragraph and filter by name. Use the
  arrow keys, Enter and Escape to navigate, choose or dismiss a command.
  **Insert block** opens the picker. The side `+` inserts below the block.
- Drag the grip to reorder blocks or open **Current block actions** in the
  toolbar. Use **Move up** and **Move down** with a keyboard or touch.
  The menu also offers **Turn into…**, **Duplicate** and **Delete block**.
  Moving a top-level list or table moves the whole block.
- Choose **Enter full screen** at the right of the page details row
  (including in read-only mode) or the formatting toolbar while editing.
  Choose **Exit full screen** or press Escape to return. Escape closes
  open menus and dialogs first. Your selection and undo history stay intact.
- Select text for the floating toolbar. Press `Alt+F10` for the sticky toolbar
  or table controls and Escape to return. Use **Style and color** to change
  alignment, font, sizing, spacing and colors, add superscript, subscript or
  ruby annotations, show invisible characters or clear formatting.
- Use `Mod+K` for a link and `Mod+F` for find and replace. Search supports
  case, whole words and regular expressions. Use **Undo** and **Redo** for
  your own live edits.
- Insert lists, checklists, quotes, callouts, collapsible sections, dividers,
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

Type `@` to mention a user. To refer to a page, task, project or user, choose
a card in **Insert block** or select text and choose **Link to Kaneo**.
Pick **Inline reference**, **Text link** or **Block card**; **Mention** is available for users.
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
  End. Escape cancels a drag or closes the move menu and keeps settings open.
  Hidden fields keep their positions.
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
show the latest saved revision. The body saves automatically. Label selections
stay local and show **Unsaved changes** until you choose **Done** and the server
confirms the save.

If another editor changed labels first, compare **Saved labels** with **Your labels**.
Choose **Use saved labels** to discard your selection, or **Keep my labels for Done**
and choose **Done** again to apply it. Body edits continue to synchronize during
a label conflict. If the server refuses a label change but still allows page edits,
Wiki refreshes the available label actions and continues saving body edits.
Choose **Discard label changes** to keep the saved labels, or **Retry labels on Done**
after your label permissions return.

If two people rename the page, compare the titles and choose
**Use saved title** or **Keep my title**.

If saving fails, use **Download draft** before leaving. The Markdown file contains
the complete source, including the current draft header and body. Copy the page title
separately. If you only change labels, the body stays byte for byte the same.
After visual edits, both live and recovered downloads preserve text and formatting.
Markdown markers and line endings can change. For example, bold text written as
`__text__` may download as `**text**`.
If you still have read access,
[download saved attachments](#export-materials) and check **Files skipped**.

- **Offline · retrying** means Wiki will reconnect automatically. Keep the tab
  open or use **Retry** after reconnecting. Closing or reloading the tab can
  lose pending edits held in memory.
- **Page replaced** means the shared session changed, for example after a
  restore. A session with no pending edits can reopen automatically. Otherwise,
  reopen the current page after saving your draft and reapply the changes you need.
- If the page now requires the Markdown editor, reopening it in the same tab
  offers **Download draft** for pending live edits. Copy the displayed title and
  download the Markdown before choosing **Discard and leave**.
- **Access changed** or **Save rejected** means the server did not accept
  the save. Check permissions, size and formatting.

## Markdown source

Use the icon-only mode control in the top action row on both new and existing
pages. Hover or focus an icon for its name: the text cursor selects **Visual editor**,
and the code brackets select **Markdown source**. The pencil remains **Suggest changes**.
Choosing source finishes pending live saves before opening manual editing.
The manual visual and source modes share the same draft. Choose **Save** to publish it.
Saving a replacement body restarts live editing. Unsupported source keeps the visual
mode disabled; both manual mode controls are disabled while a save is pending.

After saving an existing Markdown page, focus moves to the article heading
if you stayed on that page. If you reopen the same page in the same tab while a save is pending, you can
keep editing the recovered draft. When the earlier save finishes, your newer
edits stay in the draft. Save them separately before closing or reloading the tab.

Independent edits to labels and other YAML metadata can save in either order.
Two drafts that select the same labels in the same order keep the directory's
spelling, even if both authors typed a different case. Clearing the last label
with `tags: []`, `tags: null` or an empty `tags:` removes that field. In both
cases an independent change to another field can still save.
If both drafts change a field differently, inspect both headers
under **Show the latest saved revision**. Choose **Review draft against revision**
to keep your version of the disputed field and pick up independent changes to the title, header or
body. Edit the result as needed before saving. If removing a header would make
a YAML example in the body become the new header, Wiki keeps the draft open.
Use a fenced code block for the example and review the draft again.

Wiki retains the original source while the document is unchanged. After
edits it writes ordinary Markdown wherever parsing it recreates the same
content and formatting. Visual and live edits keep a leading horizontal rule
in the page body, even when the following text looks like YAML. This also applies
when deleting an introductory paragraph exposes a rule at the start of the page.
A standalone `:::wiki rich` line carries a single block
as JSON when Markdown alone would lose information. Leave a blank line on
each side. For example, this inserts an empty callout.

```markdown
:::wiki rich {"type":"wikiCallout","content":[{"type":"paragraph"}]}
```

Preserve generated `:::wiki break` separators between blocks that Markdown
would combine. Keep generated `[asset](<…>)` destinations inside directives
intact so exports can rewrite them. Use a fenced code block to show literal
directives. Wiki checks the schema, attributes and URLs before rendering.
Raw HTML, reference-style link definitions and unsupported directives may
leave a page in source mode. Bold, italic, strikethrough or highlight wrappers around compact
Inline/Mention tokens also stay in source mode to preserve their formatting.
Use Download Markdown source to retain unsupported content before manual repair.

### Compact entity Markdown

C is the only supported entity grammar in this experimental preview. Ordinary
Markdown uses the same parser; no conversion action or compatibility package is
needed. An optional first body line `:::wiki syntax 2` is current source metadata,
not a selector between old and new codecs.

| Display            | Compact spelling                           |
| ------------------ | ------------------------------------------ |
| User Mention       | `@[user:User_ID]`                          |
| Inline reference   | `[[task:Task_ID]]`                         |
| Authored text link | `[my **label**](wiki:page/Page_ID)`        |
| Block card         | `![[project:Project_ID]]` on its own block |

Inline, text-link and card support `user`, `task`, `page` and `project`.
Use complete, case-sensitive IDs of 1–256 ASCII letters, digits, `_` or `-`.
A generated card may end with `{#stable_block_id}`; preserve that anchor.
Names and logins never resolve automatically. Code, math, escaped openers and
ordinary link/image labels keep token-looking text literal. A card inside a
sentence is literal. Rich attributes use the explicit `:::wiki rich` JSON fallback.
Mention is valid only for users, including inside structured content.

Recognized old `:::wiki {…}` entity documents are converted automatically during
[upgrade maintenance](../operations/maintenance.md#compact-source-recovery). Old
non-user Mention becomes Inline reference; user Mention stays Mention. Valid old
pages and revisions open visually, and restoring an old revision creates C content.
History offers **Download original Markdown** separately from the converted view,
preserving BOM, YAML and line endings. Automatic revisions are labelled explicitly.

Malformed or ambiguous old source stays unchanged with a maintenance diagnostic.
Its unsupported view offers **Download Markdown source** for recovery and manual
repair. Readers never need a per-page conversion action.

## Comments and suggestions

Only editors see proposals and discussions. Use the checklist icon on the
right of the page details to open **Review**. A dot indicates open comments
or pending suggestions. Hover for the count.

1. Select text or a block and choose **Comment** or press `Mod+Alt+M`.
   Clear the selection to comment on the page. Use `@` to mention a member.
   Post with **Post comment** or `Mod+Enter`. In **Review → Comments**,
   reply, resolve, reopen or filter threads. Edit or delete your own comments.
   The thread author can delete the whole discussion only when all remaining
   comments are theirs. Resolve a discussion to keep other authors' replies.
   Threads can overlap. **Text removed** keeps the discussion accessible
   after its target disappears. **Target needs verification** means an older
   discussion's original coordinate format cannot be determined safely. Its quote
   and comments remain available for replying, resolving and reopening, but Wiki
   does not navigate to or highlight an uncertain fragment. This can affect some
   older C discussions whose coordinate origin was not recorded.
2. Choose **Suggest changes** to work on a separate copy of the page body.
   Edit text, formatting or blocks, use **Preview changes**, add an optional
   note and choose **Send suggestions**. The proposal excludes title and
   material changes. Use **Keep all edits in one suggestion** for a single
   decision. Wiki can otherwise split independent edits to 2–20 top-level
   text blocks. Large changes and changes to the block count stay together.
3. In **Review → Suggestions**, filter by author or status, inspect changes
   and discuss a proposal. Select text before opening review to narrow the
   list with **In selection**. When the comparison refreshes, Wiki keeps your
   position or selects the last remaining change. If no changes remain, the
   next comparison starts at the first change. If a focused navigation arrow
   disappears, focus moves to the change summary.
   Accept or reject one suggestion or select a
   group for a decision. A batch can include up to 100 proposals.
4. If the page changed, use **Check published changes** and review the new
   revision before deciding. Wiki uses surrounding text to locate an edit to a
   repeated word. If its location is ambiguous, submit a new proposal.
   **Suggest an alternative** opens a new draft.
   Acceptance publishes the merged changes. When the saved revision already
   contains them, Wiki records acceptance on that revision. For example, if
   another editor already applied the suggested text, Wiki can still apply the
   proposal's labels while keeping independent metadata and Markdown spelling
   in other paragraphs. Wiki also keeps paragraphs appended after the proposed
   edits. If both the text and labels already match, acceptance
   adds no revision. When merging concurrent changes, Wiki keeps the published
   body if only the Markdown spelling differs. Rejection leaves the page unchanged.

## History and restore

Open **History** and select a revision to preview it. Use **Load older
revisions** as needed. Choose **Compare**, set **Compare from** and select
the other revision in the list. **Swap revisions** reverses the comparison.
Inspect title, text, formatting, block structure and materials. Step through
changes or choose **Compare Markdown source**. Browsing leaves the saved
page unchanged. Readers can inspect historical labels even without restore
permission. Only editors with restore access can choose how to recover them.

To restore, select the desired older revision, choose **Restore this
revision** and verify both revision numbers before confirming. A changed
current version requires another review. Restoration adds a revision and
preserves prior versions and discussions. Live editors may need to reopen
the page.

Revisions from before migration 009 may contain label names without IDs. Choose
whether to omit those labels or recreate them. Recreating reuses existing names
and requires permission to create any missing names. If a revision recorded a
deleted label ID and someone reused its name, choose omission in the same history view and confirm again.

The history preview counts readable task references in the selected revision.
Recorded manual links come from that revision’s material history.

Restoration includes attachment membership, manual task links and related
documents where recorded. Task details and external documents remain live.
Unlinking a file can break current body links. Earlier revisions keep their
files. At upgrade or import, only the then-current revision has known
materials. Restoring an older revision with no recorded material history
leaves current materials in place. A recorded empty set clears attachments,
related documents and task links you can see. For tasks you cannot access,
Wiki keeps current links and skips missing links from the older revision.

## Related documents

- [Documentation index](../README.md) lists all Wiki guides.
- [Access](../operations/maintenance.md#access) explains which Kaneo rights
  control editing, review and recovery.
- [Storage](../operations/maintenance.md#storage) explains file size limits
  and how an administrator enables attachments and ZIP export.
- [Legacy migration](../operations/migration.md) covers importing older pages.
