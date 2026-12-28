#!/usr/bin/env bash
# Build the sidecar the way production does: straight from vidimus-svc/requirements.txt, with no VIDIMUS_REF
# build argument, and check that the vidimus inside the image is the commit pinned there.
#   check-pinned-image.sh [image-tag]
# The other CI image builds pass the resolved ref as a build argument, which takes the Dockerfile's override
# path; this one takes the path that ops/fly/deploy.sh and docker compose take by default.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$here/../.."
tag="${1:-vidimus-svc:pinned}"
pin="$(env -u VIDIMUS_REF -u VIDIMUS_MATCH_BRANCH bash "$here/resolve-vidimus-ref.sh")"
# the test stage runs the sidecar suites inside the image; the default target is the image compose runs
docker build -f "$root/vidimus-svc/Dockerfile" --target test -t "$tag-test" "$root"
docker build -f "$root/vidimus-svc/Dockerfile" -t "$tag" "$root"
got="$(docker run --rm --entrypoint python "$tag" -c \
  "import json, importlib.metadata as m; print(json.loads(m.distribution('vidimus-audit').read_text('direct_url.json'))['vcs_info']['commit_id'])")"
if [ "$got" != "$pin" ]; then
  echo "::error title=pinned image::the image built from requirements.txt holds vidimus ${got}, not the pin ${pin}"
  exit 1
fi
echo "::notice title=pinned image::built from requirements.txt with no VIDIMUS_REF; vidimus ${got} — the pin"
