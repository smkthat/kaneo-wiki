---
title: "Product principles for Wiki"
description: "Decide which features help teams keep project knowledge close to their Kaneo tasks."
status: ACTIVE
version: "1.0.0"
date: "2026-12-15"
reason: "Define how to assess proposals for project documentation, task links and optional workflows."
tags: [concept, wiki, plugins]
---

# Product principles for Wiki

Use these principles to evaluate proposals for Wiki. The goal is to keep
project knowledge close to the work without asking the team to maintain a
second tracking system.

## What belongs in Wiki

A release guide explains how to ship and why a step matters. A Kaneo task
card can show who owns the step, when it is due and whether it is done.
The team can reuse the guide for the next release without copying task updates
into the text.

Kaneo owns tasks, assignments and status changes. Wiki owns the explanation,
the discussion around a passage and the history of the page. A reader should
be able to open the original task from its card and act there.

## How to assess a proposal

1. **Start with a real problem.** Who needs the information, at what point
   in the project, and where do they look for it today?
2. **Count the steps.** Walk through the task before and after the change.
   Identify which search, repeated entry or manual update goes away.
3. **Keep one source of truth.** Which existing Kaneo action or record can
   the page use? Who would have to reconcile two copies if they diverged?
4. **Try the defaults.** Can a new team write a guide and link a task
   without configuring a workflow, connecting an AI provider or choosing
   card fields first?
5. **Account for upkeep.** What will an operator need to install, back up
   or update? What benefit justifies the extra work?

## Example — one guide, two readers

A release manager needs the due date and assignee on each task card.
A developer reading the same guide wants to see the status first.
Each reader can [choose and arrange card fields](user/editor.md#card-display)
without changing the page or creating another revision. When the assignee
updates the task in Kaneo, both readers see the new status on their next
card refresh if they display that field.

## Related documents

- [Project overview](../README.md) shows current use cases and ideas under consideration.
- [Editor guide](user/editor.md#references-and-media) explains how live task cards work today.
- [Host integration](decisions/host-integration.md#data-ownership) describes who stores each record.
- [Documentation index](README.md) links to the remaining guides.
