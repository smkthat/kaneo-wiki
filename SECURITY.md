---
title: "Security policy"
description: "Supported builds and the private reporting process for Wiki."
status: ACTIVE
version: "1.0.0"
date: "2026-12-13"
reason: "Keep sensitive reports outside public issue trackers."
tags: [security, wiki]
---

# Security policy

Security fixes target the current `develop` branch against the
[tested host revision](docs/development/setup.md#compatibility).
Historical pilot snapshots have no separate maintenance stream.

## Report privately

In the repository's **Security** tab, choose **Report a vulnerability**
when available. During private preparation contact the maintainer through
the private channel used to grant access. If neither route is available,
request a private channel without disclosing the subject or any details.
Do not post reports in issues, discussions, pull requests or public logs.

Include affected versions, the expected boundary, the observed impact and
a minimal example using synthetic data. Omit credentials, raw database
dumps and real workspace identifiers. Never test against another person's
installation or data.

## Response

The maintainer confirms receipt privately, checks affected versions, agrees
on a fix and verification plan with the reporter, and coordinates a
disclosure date after a fix or mitigation is available. Response times
depend on maintainer availability. Use [support](SUPPORT.md) for routine
installation problems and [publication checks](docs/operations/publication.md)
when preparing repository access.
