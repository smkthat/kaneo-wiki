---
title: "Security policy"
description: "Supported builds and the private reporting process for Wiki."
status: ACTIVE
version: "1.0.2"
date: "2026-12-16"
reason: "Give reporters a direct email address when the GitHub form is unavailable."
tags: [security, wiki]
---

# Security policy

Security fixes target `develop` on the
[tested host revision](docs/development/setup.md#compatibility).
Historical pilot snapshots have no separate maintenance stream.

## Report privately

Use **Security → Report a vulnerability** on GitHub if available.
If you cannot use the form, email the maintainer at `ya@smkthat.ru`.
Keep reports out of issues, discussions, pull requests and public logs.

Include affected versions, expected access or behavior, observed impact
and a minimal example using synthetic data. Omit credentials, raw logs,
database dumps and real workspace identifiers. Never test against another
person's installation or data.

## Response

The maintainer confirms receipt privately, checks affected versions and
agrees on a fix and verification plan with the reporter. They coordinate
disclosure once a fix or mitigation is available. Response times depend on
maintainer availability.

See [support](SUPPORT.md) for installation problems and
[publication checks](docs/operations/publication.md) before opening the repository.
