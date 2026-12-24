#!/usr/bin/env python3
"""Offline checks of the Fly pilot: the files agree with each other, and deploy.sh does what it says against a FAKE `fly` and
`docker` placed first on PATH. Nothing here contacts Fly; what Fly does with this configuration is not tested.

Run: python ops/fly/test_config.py      (Python >= 3.11, standard library only)
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
import tomllib
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CONF = {p.name.split(".")[0]: tomllib.loads(p.read_text()) for p in HERE.glob("*.fly.toml")}

FAKE = r'''#!/usr/bin/env python3
import json, os, sys
a = sys.argv[1:]; state = os.environ["FAKE_STATE"]; tool = os.path.basename(sys.argv[0])
if not sys.stdin.isatty() and a[:2] == ["secrets", "import"]: sys.stdin.read()
open(state + "/calls", "a").write(json.dumps([tool, *a]) + "\n")
app = a[a.index("-a") + 1] if "-a" in a else ""
vols = state + "/vol-" + app
if a[:2] == ["volumes", "create"]: open(vols, "a").write(a[2] + "\n")
if a[:2] == ["volumes", "list"]:
    if os.environ.get("FAKE_LIST_FAILS"): sys.exit(1)
    print(json.dumps([{"name": n, "state": "created"} for n in open(vols).read().split()] if os.path.exists(vols) else None))
if a[:2] == ["machine", "list"]: print(json.dumps([{}] * int(os.environ.get("FAKE_MACHINES", "1"))))
if a[:2] == ["ips", "list"]: print(json.dumps([{"Type": "private_v6"}]))
if tool == "docker" and a[0] == "run": print("# public key: age1fake")
if tool == "docker" and a[0] == "build" and os.environ.get("FAKE_BUILD_FAILS"): sys.exit(1)
'''


def deploy(tmp: Path, **env: str) -> tuple[subprocess.CompletedProcess[str], list[list[str]]]:
    """One non-dry run of deploy.sh with fake tools; returns the process and the calls of THIS run."""
    (tmp / "bin").mkdir(exist_ok=True)
    for t in ("fly", "docker"):
        (tmp / "bin" / t).write_text(FAKE)
        (tmp / "bin" / t).chmod(0o755)
    (tmp / "key.pem").write_text("-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----\n")
    (tmp / "env").write_text(f"OPENROUTER_API_KEY=x\nCLERK_SECRET_KEY=x\nCLERK_PUBLISHABLE_KEY=x\nVIDIMUS_SIGNING_KEY_FILE={tmp}/key.pem\n")
    (tmp / "calls").unlink(missing_ok=True)
    keep = {k: v for k, v in os.environ.items() if k not in ("DRY_RUN", "VIDIMUS_REF", "FLY_PREFIX", "FLY_REGION", "FLY_ORG")}
    p = subprocess.run(["bash", str(HERE / "deploy.sh")], capture_output=True, text=True, timeout=60, env={
        **keep, "PATH": f"{tmp}/bin:{os.environ['PATH']}", "HOME": str(tmp), "FAKE_STATE": str(tmp),
        "SECRETS_FILE": f"{tmp}/env", "BACKUP_AGE_KEY_FILE": f"{tmp}/age.key", **env})
    calls = (tmp / "calls").read_text().splitlines() if (tmp / "calls").exists() else []
    return p, [json.loads(c) for c in calls]


def created(calls: list[list[str]]) -> dict[str, list[str]]:
    return {c[3]: c for c in calls if c[:3] == ["fly", "volumes", "create"]}


def test_sidecar_manifests_are_on_a_volume() -> None:
    c = CONF["sidecar"]
    (mount,) = c["mounts"]
    assert mount["destination"] == c["env"]["VIDIMUS_MANIFEST_DIR"]
    assert c["env"]["VIDIMUS_MANIFEST_REQUIRE_MOUNT"] == "1"
    assert c["build"]["build-target"] == "fly"
    assert (HERE / c["build"]["dockerfile"]).resolve() == ROOT / "vidimus-svc" / "Dockerfile"
    assert not c["files"][0]["guest_path"].startswith(mount["destination"]), "the signing key must not be stored on the volume"


def test_default_image_stays_non_root() -> None:
    stages = re.split(r"(?m)^FROM ", (ROOT / "vidimus-svc" / "Dockerfile").read_text())
    assert stages[-1].strip() == "runtime", "the last stage is what compose, CI and the release build"
    assert [s.splitlines()[0] for s in stages if "USER root" in s] == ["runtime AS fly"]


def test_cost_estimate_counts_every_volume() -> None:
    src = (HERE / "cost-estimate.py").read_text()
    counted = json.loads(re.search(r"VOLUMES_GB = (\{.*\})", src).group(1))
    assert counted == {n: int(c["mounts"][0]["initial_size"].removesuffix("gb")) for n, c in CONF.items() if "mounts" in c}


def test_first_deploy_creates_what_the_configs_mount() -> None:
    with tempfile.TemporaryDirectory() as d:
        p, calls = deploy(Path(d), VIDIMUS_REF="abc123")
        assert p.returncode == 0, p.stdout[-600:] + p.stderr[-600:]
        made = created(calls)
        want = {c["mounts"][0]["source"]: (f"sca-nk-{n}", c["mounts"][0]["initial_size"].removesuffix("gb")) for n, c in CONF.items() if "mounts" in c}
        assert {k: (v[v.index("-a") + 1], v[v.index("--size") + 1]) for k, v in made.items()} == want
        m = made["manifests"]
        assert m[m.index("--snapshot-retention") + 1] == str(CONF["sidecar"]["mounts"][0]["snapshot_retention"])
        dep = next(c for c in calls if c[:2] == ["fly", "deploy"] and "ops/fly/sidecar.fly.toml" in c)
        assert dep[dep.index("--build-target") + 1] == "fly" and "VIDIMUS_REF=abc123" in dep and "--ha=false" in dep
        assert calls.index(m) < calls.index(dep), "the volume must exist before the machine"

        p, again = deploy(Path(d))
        assert p.returncode == 0, p.stderr[-600:]
        assert created(again) == {}, "a second run must not create a second, empty volume"


def test_deploy_stops_instead_of_guessing() -> None:
    for env, message in (({"FAKE_MACHINES": "2"}, "exactly one machine"), ({"FAKE_LIST_FAILS": "1"}, ""), ({"FAKE_BUILD_FAILS": "1"}, "")):
        with tempfile.TemporaryDirectory() as d:
            p, calls = deploy(Path(d), **env)
            assert p.returncode != 0 and message in p.stderr, env
            assert not any("ops/fly/app.fly.toml" in c for c in calls), f"the app was deployed anyway: {env}"
            if env != {"FAKE_MACHINES": "2"}:
                assert created(calls) == {}, env
            if "FAKE_BUILD_FAILS" in env:
                assert not any(c[:3] == ["fly", "apps", "create"] for c in calls), "nothing billable before the image builds"


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok  ", name)
