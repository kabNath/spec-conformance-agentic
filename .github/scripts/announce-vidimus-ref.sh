#!/usr/bin/env bash
# Resolve the vidimus ref, say in the job's annotations where it came from, and write it to a file.
#   announce-vidimus-ref.sh <file> <key>      e.g. "$GITHUB_ENV" VIDIMUS_REF, or "$GITHUB_OUTPUT" ref
#
# Annotations can be read without access to the job logs, so anyone can check from the run page or the
# public API which vidimus a green run tested: the pin, or a ref that replaced it.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="$1"; key="$2"
ref="$(bash "$here/resolve-vidimus-ref.sh")"
pin="$(env -u VIDIMUS_REF -u VIDIMUS_MATCH_BRANCH bash "$here/resolve-vidimus-ref.sh")"
if [ "$ref" = "$pin" ]; then
  echo "::notice title=vidimus ref::${ref} — the pin of vidimus-svc/requirements.txt"
else
  echo "::warning title=vidimus ref::${ref} replaces the pin ${pin} (VIDIMUS_REF or VIDIMUS_MATCH_BRANCH is set): this run does not test the pin"
fi
echo "${key}=${ref}" >> "$out"
