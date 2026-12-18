---
title: "Produce and verify Wiki media"
description: "Capture real product states, assemble localized films and check README assets."
status: ACTIVE
version: "1.0.4"
date: "2026-12-18"
reason: "Check the preview and centered links to the localized MP4."
tags: [wiki, technical, development]
---

# Produce and verify Wiki media

Use this procedure to capture and verify a new visual or revise the
[current film](screenplay.md). Follow the [media guide](README.md) for composition.

## Prepare a take

1. List the target languages and files to change. Follow the
   [branch workflow](../development/commands.md#branch-materials). Keep sessions,
   contact sheets, render sources and intermediate exports in the branch’s private
   output directory. Commit only the requested assets and their documentation.
2. Start a [disposable host](../development/host-check.md) with the plugin under review.
   Confirm the actual [editor behavior](../user/editor.md) and interface strings. Record
   the build, locale, font, viewport and initial state with the take.
3. Use synthetic data only. The gallery and short loop use `kaneo-wiki`. For the film,
   use Kaneo Studio → Wiki for Kaneo, Mia Kim and Alex Reed. Give both users access to
   the same page. Seed the linked tasks, document tree, text, illustration and revisions
   described in the screenplay. Keep private URLs, account details and raw exports local.
4. Compose stills at the beginning, important action and end of each changed shot. Review
   them at README width. Time a rough silent cut with held stills before capturing every
   motion. Verify the English and Russian text separately.
5. Check the [Wiki package license](../../plugins/wiki/LICENSE), [third-party notices][icons] and
   [rights guide](../development/licensing.md). Retain source credits with reusable
   materials. Check font and icon licenses again before distributing editable files.

## Capture interactions

Use Playwright with two independent browser contexts for collaboration. Match dark theme,
language, timezone, fonts and permissions. For the card sequence, a 1520 × 950 CSS viewport
at device scale 2 yields a 3040 × 1900 source. Re-measure every target after a layout change.
Wait for fonts, images, remote carets and the expected saved state before sampling.

| Event         | Capture in the host                                                                                                                                        | Check before moving on                                                                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Editing       | Record the populated page, actual selection, menu choice, toolbar feedback and finished block.                                                             | Selection and cursor refer to the same words. Use the template as an ordinary page.                                                                           |
| Card          | Open the personal settings, expand Preview and record each real toggle. Use the settings page for line count and ordering.                                 | The built-in example changes in place. Return to the live card, check its order and verify the document revision is unchanged.                                |
| Drag          | Read both grip centers. Scroll until the sticky preview and both rows fit. Press the grip, cross the real drag threshold and sample every step to release. | Track both rows and the pointer. Sample the neighboring CSS transition at frame time so capture latency cannot skip it. Verify the saved order after release. |
| Linking       | Record the card insertion and the separate attachment in Linked tasks.                                                                                     | Open the page from Linked Wiki pages as the second user.                                                                                                      |
| Collaboration | Capture Mia's screen while Alex edits another line in his own session. Stagger the starts, allow overlap and wait for both saves.                          | Both sessions show the same text. Exit live editing before Alex opens Suggest changes.                                                                        |
| Review        | Capture the note, pending suggestion, original, proposed wording, acceptance and saved result.                                                             | Check one additional revision after acceptance and preservation of the untouched line.                                                                        |
| History       | Select an older revision, return to current and choose a comparison.                                                                                       | Verify the two texts against the accepted edit. Keep restoration out of this flow.                                                                            |
| Status        | Update the actual task in Kaneo. Return to the page and wait for the real card refresh.                                                                    | The document revision stays the same while the task state changes.                                                                                            |

The approved search illustration belongs inside the design section. Keep its proposal
label visible at the closest crop. Capture the disclosure opening. Leave the search
controls inside the image inert.

## Assemble motion

Keep one frame timeline per language. Use the same shot identifiers across takes.
For each shot, record its first frame, exclusive end, source states, crop keyframes,
pointer locations, button state, cue and expected result. Build the camera and pointer
in HTML and CSS around the captured states. Resolve transforms from frame numbers so
seeking to a frame gives the same result regardless of render speed.

- Use the native state for the content, menu, caret, preview, selected option and diff.
  Add only the stage, light, typography, cursor emphasis and camera in post.
- Keep one continuous camera path across adjacent shots. Ease the endpoints and check
  velocity at joins. Use a short blend for a surface change. Avoid blending text across
  drag samples or applying a fade to each keystroke.
- For the current 30 fps film, use 18 consecutive drag samples over 0.6 seconds.
  Drive the cursor from measured grip positions. The adjacent row settles underneath.
  Make each click visible before the next change. Keep the final order on screen.
- Wait for image decode and fonts on every render worker. Render a numbered sequence,
  check for gaps, then encode. Retiming one language requires recalculating its chapter
  boundaries. Match meaning and action across languages even when line breaks differ.

## Export and inspect

For a numbered sequence starting at `00000.jpg`, run this inside the private take folder
with a fresh output name. Replace `en` with `ru` for the other locale. The example creates
a silent progressive-download H.264 file from already composed 2280 × 1200 frames.

```sh
ffmpeg -n -framerate 30 -start_number 0 -i 'frames/en/%05d.jpg' \
  -vf 'scale=out_color_matrix=bt709:flags=accurate_rnd+bilinear,format=yuv420p' \
  -c:v libx264 -preset medium -crf 22 -g 60 -colorspace bt709 \
  -color_trc bt709 -color_primaries bt709 -movflags +faststart -an promo-en.mp4
ffprobe -v error -show_entries stream=codec_type,codec_name,width,height,avg_frame_rate,nb_frames,duration promo-en.mp4
ffmpeg -v error -xerror -i promo-en.mp4 -f null -
```

Expect one H.264 video stream at 30/1 and a clean decode. Match the frame count to the
[screenplay](screenplay.md). Compare decoded frames with source frames at the smallest
text, fastest drag and comparison panes. Check for cropped menus, flicker, duplicate
frames, accidental focus rings and a pointer that lags behind the object.

Watch both films at normal speed. Ask a second viewer to identify
who proposed the change, which task closed and why the third example matters. Record
any missed cue before revising the cut. Keep a higher quality take locally if needed.

## Review the overview

Keep the [English](../../README.md) and [Russian](../../README.ru.md) root overviews
free of YAML frontmatter. Use one local file per `src` or `srcset` attribute.
Keep filenames paired under [en](../assets/readme/en) and [ru](../assets/readme/ru).

| Asset                                                 | Verification                                                                                                                        |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `cover.webp`                                          | Check heading and illustration at desktop and mobile widths, in light and dark themes.                                              |
| `demo.webp`                                           | Watch two loops. Check the join and the click target. Retain the existing DOC-24 preview when updating only the film.               |
| `demo-small.webp`                                     | At 540 px and below, verify the narrow version loads and the action remains legible.                                                |
| `demo-still.webp`                                     | Put the reduced-motion source first. Verify that it wins even on a narrow screen and that the link still opens the film.            |
| `promo.mp4`                                           | Follow the short preview and the centered link below the catalog button to the matching MP4 file.                                   |
| Gallery and ideas                                     | Review all four rows in the two-column gallery and the concept labels. Follow the tool links and read the overview with images off. |
| [Social preview](../assets/readme/social-preview.png) | Check the separate 1280 × 640 image. Changing this file leaves GitHub settings unchanged.                                           |

Run `make docs-check` from the repository root for Markdown, metadata, anchors, links and
media name parity. Run `make check` for the everyday suite. Check the rendered overviews
locally, then verify the actual GitHub rendering and raw links when the change is available
there. Automated path checks cannot verify playback. Publishing or changing repository
settings requires separate approval.

## Reusable shot brief

Supply only synthetic text and approved references. Use the brief for direction and
storyboard review. Record product behavior in the host.

> Show [person] using [decision] to finish [job]. Begin at [verified UI state].
> Frame [control] and [visible consequence] together. Follow the pointer to [target],
> hold [result] for [reading time] and match [landmark] into the next shot.
> Keep the book and name aligned with one short cue. Preserve native feedback.
> Supply the EN and RU copy, the static alternative and the behavior to verify.
> Mark any design concept within the illustration.

## Related documents

- [Overview checks](../development/commands.md#check-the-project-overview) for the Make target.
- Storyboard method adapted for recorded UI and bilingual timing from
  [Visual Skills](https://github.com/smixs/visual-skills) by Serge Shima,
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

[icons]: ../../plugins/wiki/THIRD_PARTY_NOTICES.txt
