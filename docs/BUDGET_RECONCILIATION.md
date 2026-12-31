# OpenRouter budget: reconciling the ledger with the account (31 Dec 2026)

## What was read

Only usage metadata was read, through `scripts/paid-preflight.ts --check-key --check-account`. The key itself was never printed.

| source | figure (USD) |
|---|---|
| ledger (`eval/budget-ledger.json`), sum of all entries | 4.8107 |
| — historical six runs (one entry, list-price estimate) | 3.065 |
| — entries of 31 Dec (per-call `usage.cost`) | 1.7457 |
| the key's own lifetime usage (`GET /api/v1/key`) | 1.7457 |
| the key's credit limit / limit remaining | 4.93 / 3.1843 |
| the account's credits bought (`GET /api/v1/credits`) | 10.00 |
| the account's usage by **all** keys | 6.4350 |

## What this establishes

- **This key matches the ledger.** Its lifetime usage (1.7457) is exactly the sum of the ledger entries recorded since 31 Dec. Every call made with this key is in the ledger.
- **The other 4.689 USD came through other keys** on the same account, or before this key existed: 6.4350 − 1.7457 = 4.6893.
- **1.624 USD of that is not in the ledger.** The ledger records 3.065 USD for the six historical runs, which leaves 4.689 − 3.065 = 1.624 USD unattributed. That spend could be other use of the account, or historical runs that were priced above their list-price estimate. The repository cannot tell these apart.
- **The per-key history cannot be read with this key.** `GET /api/v1/activity` answers HTTP 403. It needs a management key, which this project does not hold and has not created.

## Budget readings

| reading | left under the 8 USD cap |
|---|---|
| ledger (owner's decision of 31 Dec: the recorded past runs count) | 3.189 |
| **conservative: every dollar the account has used counts** | **1.565** |
| credit left on the account (a hard stop, not a budget) | 3.565 |

Until the owner says which reading applies, every new paid campaign must fit the **conservative** reading. `paid-preflight.ts --check-account` now refuses any campaign whose high estimate exceeds either reading, or the credit left on the account.

## What stops spending automatically

- **The key's credit limit.** OpenRouter enforces it whatever the code does. It is set at 4.93 USD, with 3.184 left, which is *above* the conservative 1.565, and only the owner can lower it. Doing that is the one action that would make the conservative reading a hard stop.
- **The per-campaign stop in each paid harness.** `scripts/eval-redteam-live.ts` and the Vidimus `research/b6_llm.py` add up the `usage.cost` that OpenRouter returns for each call. They stop before a call that could cross the campaign's pre-registered maximum.
- **No automatic top-up is configured, and none will be.**

## Owner actions that would close the question

1. Look at the account's activity page and say whether the 1.624 USD belongs to this project.
2. Optionally, lower the key's credit limit to the reading you choose.
