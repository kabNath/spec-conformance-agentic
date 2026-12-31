# Dependabot

Prepared on 31 Dec 2026. Dependabot was disabled on this repository and on vidimus. Nothing below has been switched on.

## What the configuration file does

`.github/dependabot.yml` asks for **version updates** once it is on `main`. Each one arrives as a pull request and goes
through the same CI and review as any other change; nothing merges itself. Every Monday Dependabot checks:

| ecosystem | directory | grouping, limits |
|---|---|---|
| npm | `/` | minor and patch updates grouped; majors one by one (Clerk and Next majors need the real-instance checklist of `docs/CLERK_NEXT16_VALIDATION.md`); at most 5 open |
| pip | `/vidimus-svc` | **`vidimus-audit` ignored**: the pin moves only by hand, to a validated commit on vidimus `main` |
| docker | `/`, `/vidimus-svc`, `/ops/backup` | at most 3 open |
| GitHub Actions | `/` | grouped |
| Terraform | `/infra/terraform` | monthly; the infrastructure is not applied (D14) |

## What the owner switches on, in the repository settings

**Settings → Code security**:

1. **Dependabot alerts** — reports advisories against the dependency graph. Read-only, no pull request.
2. **Dependabot security updates** — opens a pull request for an advisory that has a fix. It goes through CI like any other.
3. Optional: **grouped security updates**.

Merging `.github/dependabot.yml` switches on the version updates only. The alerts and security updates are the owner's switch.

For vidimus, the same file is prepared as a patch (`dependabot-vidimus.patch` in the owner's local backup folder). Like any vidimus
commit, it needs the owner's DCO sign-off. Dependabot's own pull requests there are not blocked by the DCO check: vidimus
`scripts/check_dco.py` exempts authors whose e-mail matches `[bot]@` and names that include `dependabot`.

## Advisories at the time of writing (31 Dec 2026)

- `npm audit` on `main`: 0, including `--omit=dev`.
- `pip-audit` on `vidimus-svc/requirements.txt`: no known vulnerability.
- Local, non-shipped environments (research and tooling virtual environments): see the execution register.
