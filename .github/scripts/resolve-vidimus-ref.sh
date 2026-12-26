#!/usr/bin/env bash
# Print the git ref of the vidimus library to build and test against.
#
# Resolution order:
#   1. $VIDIMUS_REF                 — explicit override, for testing another ref on purpose.
#   2. $BRANCH, but only when $VIDIMUS_MATCH_BRANCH is set and vidimus has a branch
#      of that name — the old opt-in convenience for a coordinated two-repo change.
#   3. The commit pinned in vidimus-svc/requirements.txt — the default.
#
# The default is deliberately an immutable commit rather than `main`. Resolving to a
# moving branch meant this repository tested against whatever vidimus happened to be
# that day: a change over there could turn CI here red without a commit here, and a
# green run proved nothing about the version actually shipped. The pin is the version
# the service declares, so that is the one CI exercises.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="${VIDIMUS_REQUIREMENTS_ROOT:-$here/../..}"
req="$root/vidimus-svc/requirements.txt"
repo="${VIDIMUS_REPO_URL:-https://github.com/kabNath/vidimus.git}"

if [ -n "${VIDIMUS_REF:-}" ]; then
  echo "$VIDIMUS_REF"
  exit 0
fi

if [ -n "${VIDIMUS_MATCH_BRANCH:-}" ] && [ -n "${BRANCH:-}" ] \
   && git ls-remote --exit-code --heads "$repo" "$BRANCH" >/dev/null 2>&1; then
  echo "$BRANCH"
  exit 0
fi

# Parse the PEP 508 direct reference, e.g.
#   vidimus-audit @ git+https://github.com/kabNath/vidimus.git@<40-hex>
pinned="$(sed -n 's/.*@ *git+[^@]*@\([0-9a-f]\{7,40\}\).*/\1/p' "$req" | head -n1)"

if [ -z "$pinned" ]; then
  echo "resolve-vidimus-ref: no immutable commit pinned in $req" >&2
  echo "resolve-vidimus-ref: set VIDIMUS_REF to choose a ref explicitly" >&2
  exit 1
fi

echo "$pinned"
