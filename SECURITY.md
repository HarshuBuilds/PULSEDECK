# Security Policy

## Supported versions

Security fixes go into the latest release line on `main`. The current release
line is 3.x (latest: 3.17.0).

## Reporting a vulnerability

Please do not open a public issue for a security problem.

- Preferred: use GitHub private vulnerability reporting at
  https://github.com/HarshuBuilds/PULSEDECK/security/advisories/new
- Or email hschauhan.code@gmail.com with `PulseDeck security` in the subject.

Include what you can:

- What is affected (route, file, tool or UI action)
- Steps to reproduce, or a small proof of concept
- The version or commit you tested
- The impact you believe it has
- Any suggested fix

You should get an initial reply within a few days. Please give time for a fix
and a release before you publish details.

## Security model

PulseDeck is local-first. It has no hosted accounts, no cloud database and no
telemetry. The main pieces to know:

- **Local by default.** The Agent Bridge and the standalone server bind to
  `127.0.0.1` unless `PULSEDECK_HOST` is set. Binding to `0.0.0.0` exposes the
  studio and bridge to your network.
- **Shared secret.** Set `PULSEDECK_TOKEN` to require a token on `/agent` and
  `/api` routes. Send it as a bearer token. Do not commit it.
- **CORS.** The bridge allows loopback origins by default. Review this before
  you expose it through a proxy.
- **Path scope.** `/api/song` reads and writes only inside the workspace songs
  directory. Paths that escape that folder are rejected.
- **No secrets in the repo.** Never commit `.env` files, tokens, API keys or
  personal data. `.mcp.json.example` shows the config shape with a placeholder.
- **Docker.** The image runs the standalone server. Mount a data volume for
  `/data` and set `PULSEDECK_TOKEN` if the port is reachable by others.

## Out of scope

- Problems that need an attacker to already control your machine or browser
  profile
- Reports about third-party sample libraries or soundfonts loaded by the user
- Denial of service from very large song files on a server you exposed yourself
  without `PULSEDECK_TOKEN`

Thank you for helping keep PulseDeck and its users safe.
