---
title: "Product principles for Wiki"
description: "Decide which features help teams keep project knowledge close to their Kaneo tasks."
status: ACTIVE
version: "1.0.1"
date: "2026-12-16"
reason: "Show how a guide and a linked task share context without duplicating updates."
tags: [concept, wiki, plugins]
---

# Product principles for Wiki

Use these questions to assess proposals for sharing project knowledge in Kaneo.

## What belongs in Wiki

A release guide explains each step and why it matters. Wiki keeps the
discussion and revision history. A task card shows the assignee, due date
and status from Kaneo. Readers open the task from the card to update it.
[Link the task in Materials](user/editor.md#link-a-task) so the next person
can find the guide from the task.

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

A release manager puts the due date and assignee first. A developer puts
the status first. Both can [arrange card fields](user/editor.md#card-display)
without creating a page revision. When the assignee updates the status in
Kaneo, the next refresh updates every card that shows it.

## Related documents

- [Project overview](../README.md) shows current use cases and ideas under consideration.
- [Editor guide](user/editor.md#references-and-media) explains how live task cards work today.
- [Host integration](decisions/host-integration.md#data-ownership) describes who stores each record.
- [Documentation index](README.md) links to the remaining guides.
