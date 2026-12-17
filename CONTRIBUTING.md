# Contributing to PulseDeck

Thanks for your interest. PulseDeck is a local-first music studio that both
humans and AI agents can drive. Issues, fixes, docs, tests, templates and
sample music are all welcome.

## Code of conduct

By taking part you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
Report security problems through [SECURITY.md](SECURITY.md), not in a public
issue.

## Setup

Requirements:

- Node.js 22 or newer (CI uses Node 22)
- npm
- On Linux, headless browser checks may need the libraries from
  `bash scripts/setup-browser-deps.sh`

```bash
git clone https://github.com/HarshuBuilds/PULSEDECK.git
cd PULSEDECK
npm ci
npm run dev        # http://localhost:4400
```

The dev server runs Vite on port `4400` and mounts the local Agent Bridge
(`server/agentBridge.ts`).

## Project layout

| Path | What lives there |
| --- | --- |
| `src/types/` | Data models — change these first |
| `src/music/` | Pure music theory, harmony, groove and composer logic (no DOM, no audio) |
| `src/audio/` | Web Audio engine, voices and WAV/MIDI/ ZIP exporters |
| `src/state/` | IndexedDB library, migrations, disk sync |
| `src/stage/`, `src/components/` | 3D stage and studio UI |
| `src/hooks/` | Studio state and effects |
| `server/` | Agent Bridge, MCP server and standalone server |
| `cli/` | Command-line entry points |
| `templates/` | 13 genre templates and their recipes |
| `samples/` | Committed sample tracks, including the 20-track album |
| `tests/` | Unit, integration and Playwright E2E suites |
| `docs/` | SongScript manual, plans, research and release notes |

Read [AGENTS.md](AGENTS.md) before a large change. It lists the module
boundaries and rules that keep the toolchain fast and deterministic.

## Checks before you push

Run these before every pull request:

```bash
npm run typecheck
npm test
npm run build
```

Useful focused commands:

```bash
node scripts/run-tests.mjs --unit-only   # fast unit and integration suites
npm run verify                           # typecheck, suites, build, toolchain, bridge, per-version table
npm run verify:tool                      # CLI, MCP and server end to end
npm run templates:audit                  # template quality gates
npm run e2e:visual                       # headless Chromium studio check
```

Rules of thumb:

- For a logic or state change, add or update a focused test in `tests/`.
- Never claim a check passed unless you ran it after your last edit.
- Keep `src/music/` free of React, DOM and Web Audio side effects.
- Do not add `tailwind.config.js` or a PostCSS config; Tailwind v4 uses the
  Vite plugin.
- Do not commit `dist/`, `dist-tool/`, `.pulsedeck/`, `.tmp/`, `node_modules/`,
  API keys or bridge tokens.
- Keep sample album renders tracked only where the album README says so.

## Documentation sync

When a change alters behavior, commands, paths or symbols:

1. Update the living docs it touches (`README.md`, `docs/*.md`,
   `skills/*/SKILL.md`, `AGENTS.md`).
2. Add a bullet to the top entry of [CHANGELOG.md](CHANGELOG.md) in the same
   format: `**Bold title** — description with exact files or symbols`.
3. Do not edit historical changelog entries or the known-bugs note unless the
   change is specifically about them.

## Commits and pull requests

- Branch from `main` and use a clear branch name, for example
  `feat/short-topic` or `fix/short-topic`.
- Write short, focused commits. Prefixes used in this repo: `feat(scope):`,
  `fix(scope):`, `docs:`, `test:`.
- Keep each pull request focused on one topic. Fill in the pull request
  template.
- CI runs typecheck, tests and build on every pull request to `main`.
- Never rewrite shared history without asking the maintainer first.

## Creating or changing music

- SongScripts compile with `npm run deck -- script <file> --auto-repair`.
- Check a song with `npm run deck -- audit <song> --audio` and repair mix
  problems with `npm run deck -- mix-doctor <song> --fix`.
- Render with `npm run deck -- render <song> --out <dir> --midi`.
- The 20-track album has its own builder and listening guide under
  [`samples/20-track-album/`](samples/20-track-album/README.md).
- Automated checks measure levels, notes, gates and loudness. They do not
  replace listening by ear. Say what you measured and what you did not hear.

## Questions

Open an issue or start a pull request with a clear description. Small, real
improvements are better than large rewrites.
