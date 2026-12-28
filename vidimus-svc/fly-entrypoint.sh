#!/bin/sh
# Entrypoint of the Dockerfile's `fly` stage. Starts as root ONLY to make the mounted volume and the secret file usable by the
# service user, then drops to that user for good. Needed because a volume mounted at run time hides the directory (and its
# owner) that the image prepared, and Fly does not document the owner of a new volume or the mode of a [[files]] secret.
set -eu
dir="${VIDIMUS_MANIFEST_DIR:?}"
if [ "$(id -u)" = 0 ]; then
  # Never chown a directory of the image: without the mount the service itself refuses to start (VIDIMUS_MANIFEST_REQUIRE_MOUNT).
  if mountpoint -q "$dir" && [ "$(stat -c %U "$dir")" != svc ]; then chown -Rh svc:svc "$dir"; fi
  key="${VIDIMUS_SIGNING_KEY_FILE:-}"
  if [ -n "$key" ] && [ -f "$key" ] && ! setpriv --reuid=svc --regid=svc --clear-groups test -r "$key"; then
    # /run is on the root file system, which Fly resets at every start: the key does not reach the volume.
    install -o svc -g svc -m 400 "$key" /run/vidimus-signing-key.pem
    export VIDIMUS_SIGNING_KEY_FILE=/run/vidimus-signing-key.pem
  fi
  exec setpriv --reuid=svc --regid=svc --clear-groups --no-new-privs "$@"
fi
exec "$@"
