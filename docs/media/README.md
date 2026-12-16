---
title: "Wiki media guide"
description: "Direct product films, stills, covers and README previews for Wiki for Kaneo."
status: ACTIVE
version: "1.0.0"
date: "2026-12-16"
reason: "Give all Wiki visuals a common story, composition and interaction language."
tags: [wiki, concept, development]
---

# Wiki media guide

Use this guide to decide what a viewer should notice and how to stage it. It applies to
the [English](../../README.md) and [Russian](../../README.ru.md) overviews and to feature
illustrations. Pick the appropriate companion document before preparing a shot.

| Decision | Owner |
| --- | --- |
| What should the viewer understand? What belongs in the frame? | This guide |
| Who acts, what changes and when in the current film? | [Bilingual screenplay](screenplay.md) |
| How do we capture, export and check the assets? | [Production and review](production.md) |

## Start with the next use

**Keep project knowledge close to the work.** Show someone using a decision after the task
that produced it has closed. A developer should be able to follow the example in silence.
A new Kaneo user should see where to go to repeat it.

Start with a task someone already has. Follow a link into Wiki, make one decision concrete,
then show its consequence back in Kaneo. A reviewer who spots a test that can never fail
gives the viewer a reason to care about comparing two versions.

- Give each shot one question. Define the starting state, the action and what visibly changes.
  Hold the result until the viewer can answer the question.
- Keep assignment, status and dates in Kaneo. Let Wiki carry the problem, rationale, examples
  and decisions. Show one fact in two places only when a live card connects them.
- Use real project language and synthetic participants. Leave secondary structure visible
  for context. Open a menu only when the next choice matters.
- Use a title when time or ownership changes. Let the interface explain routine actions.
  End on the consequence, then use the short brand line once.

## Frame the interface

Use these dimensions as a starting point for the current landscape composition. Values are
in design pixels at 1140 × 600. Double them for the video master.

| Layer | Direction |
| --- | --- |
| Background | Indigo gradient from `#292876` through `#5640c2` to `#23236a`. Add a soft peach light at the top right and cyan at the lower left. Keep the large book silhouette faint. |
| Identity | A white open book, 21 px, followed by Wiki for Kaneo in Geist at about 20 px. Start at x 36. Align with the chapter cue in the same 51 px band at y 11. |
| Cue | Center a single short line in 27 px semibold Geist. Check the longer locale against the wordmark. Keep both outside the moving interface. |
| Stage | Place the 952 px wide dark panel at x 94, y 86. Let its lower edge extend below the frame. Use a 16 px corner, a thin light rim and a soft shadow. |
| Product | Preserve the host theme, typography, icons and spacing. Keep the active page and its parents visible whenever the tree is in frame. |
| Titles | Use the book and name once above the line. Hide the corner mark and chapter cue during full-frame titles. Leave room for balanced wrapping. |

Keep depth subtle. Rotate the panel only a few degrees and let it rise from the bottom
on entry. Keep the text plane readable. Move the crop inside the panel to follow work.
Avoid competing zooms, continuous orbiting or a second window floating over the host.

## Direct attention

1. **Orient.** Establish the page or task and one stable landmark. Move in before the
   action. For a toggle, frame the control and its preview together.
2. **Act.** Bring the cursor to the actual hit target, pause briefly, then press. Use a
   small compression and a fading click ring. Preserve native selection and focus feedback.
   Avoid flashing outlines around an entire block.
3. **Show the response.** Keep the camera still during selection, typing or dragging.
   During a drag, hold the grip under the pointer and let the adjacent row make room.
   During typing, accelerate intermediate characters and leave the final phrase legible.
4. **Carry the eye.** Start and end a pan gently. For a long move, widen the crop,
   move faster through the middle and settle near the next target. Match on a shared
   object or action. Use a separate title for a genuine time jump.

Give a short result roughly one second before moving on. Allow several seconds for a
sentence, a proposal or a comparison. Check silent playback at the displayed size and
adjust the hold for each language. Spend extra time on the decision, trim idle menus.

For Review, show the author and reason before the proposed wording and the accept action.
For History, hold close on the list, move down through several entries, then pull back
and move right to the changed passage. Keep the same paragraph in view across both panes.

## Choose a format

- **Full film.** Follow the complete story. Native controls are recorded interactions.
  The viewer opens a silent MP4 from the preview or text link. Keep chapter indexes,
  playback hints and simulated controls out of the picture.
- **Short loop.** Pick one self-contained action with a visible result and a quiet join.
  The current DOC-24 example stands on its own. It opens a separate film about a feature
  specification. Explain the difference in the surrounding copy.
- **Mobile and reduced motion.** Reframe the action around its essential control for
  narrow screens. Choose a settled result for the still. It must work without the cursor,
  movement or knowledge of the preceding frame.
- **Cover and social preview.** Pair the book and a short promise with one recognizable
  product surface. Keep key type inside the central area and check a thumbnail crop.
- **Feature illustration.** Crop one legible example per claim. Keep the page heading
  or field label that identifies it. Describe the visible result in the alt text.

## Protect the product story

Confirm behavior in the [editor guide](../user/editor.md) and a running build. A template
is an ordinary page whose contents can be copied. Draft in the example is styled text.
Inserting a card and linking a task in Materials are separate actions. Personal display
settings affect the reader's view. Direct edits, proposals and accepted revisions each
have different consequences.

Label an unbuilt idea inside the illustration itself, keep its document context and
never drive the cursor through its proposed controls. Apply the same rule to a still that
may circulate alone. Use the actual interface for every shipped feature.

## Related documents

- [Documentation index](../README.md) for user and contributor guides.
- [Product principles](../product-principles.md) for the boundary between Kaneo and Wiki.
- [Screenplay](screenplay.md) for the current cut and [production](production.md) for delivery.
