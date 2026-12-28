#!/usr/bin/env bash
# Test for resolve-vidimus-ref.sh using a throw-away local repo as the "remote"
# and a throw-away requirements.txt as the pin.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

git init -q "$tmp/vid" && cd "$tmp/vid"
git -c user.name=t -c user.email=t@t commit -q --allow-empty -m init
git branch -M main && git branch feat/phase1

PIN=0123456789abcdef0123456789abcdef01234567
mkdir -p "$tmp/root/vidimus-svc"
cat > "$tmp/root/vidimus-svc/requirements.txt" <<EOF
fastapi>=0.110
# a comment mentioning vidimus
vidimus-audit @ git+https://github.com/kabNath/vidimus.git@$PIN
EOF

# The repository variables VIDIMUS_REF and VIDIMUS_MATCH_BRANCH may be in the environment of the CI step; the cases below must not inherit them.
check() { # <expected> <env assignments...>
  local expected="$1"; shift
  local got; got="$(env -u VIDIMUS_REF -u VIDIMUS_MATCH_BRANCH "$@" "$here/resolve-vidimus-ref.sh")"
  [ "$got" = "$expected" ] || { echo "FAIL: expected '$expected', got '$got' ($*)"; exit 1; }
  echo "ok   $expected  ($*)"
}
fails() { # <env assignments...> — the script must exit non-zero
  if env -u VIDIMUS_REF -u VIDIMUS_MATCH_BRANCH "$@" "$here/resolve-vidimus-ref.sh" >/dev/null 2>&1; then
    echo "FAIL: expected a non-zero exit ($*)"; exit 1
  fi
  echo "ok   exits non-zero  ($*)"
}

U="VIDIMUS_REPO_URL=$tmp/vid"
R="VIDIMUS_REQUIREMENTS_ROOT=$tmp/root"

# the pin is the default, whatever branch is being built
check "$PIN"      "$U" "$R" BRANCH=feat/phase1
check "$PIN"      "$U" "$R" BRANCH=main
check "$PIN"      "$U" "$R" BRANCH=
# an explicit override still wins
check feat/phase1 "$U" "$R" BRANCH=main VIDIMUS_REF=feat/phase1
# branch matching is opt-in, and only when that branch exists upstream
check feat/phase1 "$U" "$R" BRANCH=feat/phase1 VIDIMUS_MATCH_BRANCH=1
check "$PIN"      "$U" "$R" BRANCH=feat/unknown VIDIMUS_MATCH_BRANCH=1
# a requirements file with no immutable pin is an error, not a silent fall back to main
mkdir -p "$tmp/nopin/vidimus-svc"
echo 'vidimus-audit @ git+https://github.com/kabNath/vidimus.git@main' \
  > "$tmp/nopin/vidimus-svc/requirements.txt"
fails "$U" "VIDIMUS_REQUIREMENTS_ROOT=$tmp/nopin" BRANCH=main

echo "all resolve-vidimus-ref tests passed"
