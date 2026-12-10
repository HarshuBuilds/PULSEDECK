#!/usr/bin/env bash
#
# PulseDeck — provision the libraries Chromium needs for `npm test`.
#
# Run it, or source it to keep the environment in your shell:
#
#   npm run browser:libs          # node entry point, same work
#   source scripts/setup-browser-deps.sh
#
# It is safe to run again: a ready cache in .cache/browser-deps skips the
# download. A root shell uses `playwright install-deps`; otherwise the distro
# packages are unpacked into the cache, so no root access is required.
#
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
env_file="$root/.cache/browser-deps/env.sh"

node "$root/scripts/browser-libs.mjs" --write-env "$env_file"

# shellcheck disable=SC1090
. "$env_file"

echo "browser deps ready: ${PULSEDECK_BROWSER_DEPS:-$root/.cache/browser-deps}"
