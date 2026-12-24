# Build from the repo root (the calibration table lives in eval/):
#   docker build -f vidimus-svc/Dockerfile .                  -> runtime image (last stage)
#   docker build -f vidimus-svc/Dockerfile --target fly .     -> same service for a platform whose volume may be root-owned
#   docker build -f vidimus-svc/Dockerfile --target test .    -> runs the test suite inside the image
FROM python:3.12-slim AS base
WORKDIR /svc
# git is needed by pip to install vidimus from its GitHub repo.
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
# VIDIMUS_REF (branch, tag or commit) replaces the vidimus pin of requirements.txt for THIS build only; empty = the pin.
# The URL is given without a project name on purpose: the distribution was renamed vidimus -> vidimus-audit, and
# "vidimus @ git+..." on a renamed ref makes pip discard it and look for an unrelated `vidimus` on PyPI.
ARG VIDIMUS_REF=""
COPY vidimus-svc/requirements.txt vidimus-svc/preflight.py ./
RUN if [ -n "$VIDIMUS_REF" ]; then \
      grep -v '^vidimus' requirements.txt > /tmp/requirements.txt && \
      pip install --no-cache-dir -r /tmp/requirements.txt "git+https://github.com/kabNath/vidimus.git@${VIDIMUS_REF}"; \
    else pip install --no-cache-dir -r requirements.txt; fi
# Fail the build, with the merge-order explanation, if the installed vidimus lacks anything the sidecar imports.
RUN python preflight.py

# --- test stage: same layout as the repo, dev deps, runs the suites. Not part of the runtime image.
FROM base AS test
WORKDIR /app
COPY vidimus-svc/ /app/vidimus-svc/
COPY eval/ /app/eval/
# Dev-only lines: installing the whole file would put the pinned vidimus back over a VIDIMUS_REF build.
RUN grep -v '^-r' vidimus-svc/requirements-dev.txt > /tmp/dev.txt && pip install --no-cache-dir -r /tmp/dev.txt
RUN python vidimus-svc/test_attest.py && python vidimus-svc/test_calibration.py && python vidimus-svc/test_keys.py && python vidimus-svc/test_verify_and_sign.py \
 && python vidimus-svc/test_preflight.py && python vidimus-svc/test_image_files.py && python vidimus-svc/test_manifest_durability.py

# --- runtime image (what the default target, at the end of the file, is)
FROM base AS runtime
# Every local module main.py imports (test_image_files.py fails if one is missing here).
COPY vidimus-svc/main.py vidimus-svc/auth.py vidimus-svc/manifest_store.py vidimus-svc/calibration.py vidimus-svc/trust.py vidimus-svc/trusted-keys.json ./
COPY eval/calibration.json /svc/calibration.json
ENV VIDIMUS_CALIBRATION_FILE=/svc/calibration.json \
    VIDIMUS_KEYS_DIR=/data/vidimus-keys \
    VIDIMUS_MANIFEST_DIR=/data/vidimus-manifests
# Import the service the way uvicorn will: an image that cannot start must not build.
RUN VIDIMUS_MANIFEST_DIR=/tmp/import-check python -c "import main" && rm -rf /tmp/import-check
# Keys: mount a persistent volume on /data/vidimus-keys, or pass VIDIMUS_SIGNING_KEY_PEM.
# The service refuses to start with neither, unless VIDIMUS_ALLOW_EPHEMERAL=1 (local dev only).
# Non-root; /data (keys) is owned by that user so a fresh named volume is writable.
RUN useradd --system --uid 10001 --no-create-home svc && mkdir -p /data/vidimus-keys /data/vidimus-manifests && chown -R svc:svc /data
USER svc
VOLUME ["/data"]
EXPOSE 4319
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:4319/health', timeout=2).status==200 else 1)"
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "4319"]

# --- Fly: identical, except that it starts as root to hand the mounted volume to `svc`, then drops to it (fly-entrypoint.sh).
FROM runtime AS fly
USER root
COPY vidimus-svc/fly-entrypoint.sh /usr/local/bin/fly-entrypoint.sh
ENTRYPOINT ["/usr/local/bin/fly-entrypoint.sh"]
# Setting ENTRYPOINT discards the inherited CMD.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "4319"]

# --- default target: must stay last, and must stay the non-root runtime image.
FROM runtime
