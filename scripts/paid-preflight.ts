// Preflight of a paid evaluation campaign: configuration, budget and a hard spending limit, checked before any paid call.
//
//   npx tsx --env-file=.env.local scripts/paid-preflight.ts --campaigns p4-v3,p3-rerun            # no network call
//   npx tsx --env-file=.env.local scripts/paid-preflight.ts --campaigns p4-v3 --prices            # + public price list
//   npx tsx --env-file=.env.local scripts/paid-preflight.ts --campaigns p4-v3 --prices --check-key  # + the key's own limit
//   ... --check-key --check-account   # + the account's total usage (GET /api/v1/credits): the conservative reading
//
// Nothing here makes a model call or spends credit. --prices reads OpenRouter's public model list (no key sent).
// --check-key sends the key to OpenRouter only, to GET /api/v1/key, which returns the key's usage and credit limit.
// The key itself is never printed, logged or written: only "present" or "missing", and its format.
//
// GO needs all of: the configuration complete (key, assessor model, verifier of another family, pinned verifier provider);
// the high estimate of the campaigns within the budget left under the cap (eval/budget-ledger.json); and, with --check-key,
// a credit limit set on the key that is no higher than the budget left. That limit is what actually stops spending: OpenRouter
// refuses calls beyond it, whatever this script or the evaluation code does.
import { readFileSync } from "node:fs";

export interface Ledger {
  cap_usd: number;
  entries: { id: string; usd: number }[];
  rates_usd_per_call: { low: number; high: number };
  campaigns: Record<string, { calls: number; note?: string }>;
}

export interface KeyInfo { limit: number | null; usage: number; limit_remaining: number | null }

/** The account behind the key, from GET /api/v1/credits: everything bought and everything used, by any key. */
export interface AccountInfo { total_credits: number; total_usage: number }

const round = (x: number) => Math.round(x * 1e4) / 1e4;

export function budget(ledger: Ledger) {
  const spent = round(ledger.entries.reduce((a, e) => a + e.usd, 0));
  return { cap: ledger.cap_usd, spent, remaining: round(ledger.cap_usd - spent) };
}

export function estimate(ledger: Ledger, ids: string[]) {
  const unknown = ids.filter((id) => !(id in ledger.campaigns));
  if (unknown.length) throw new Error(`unknown campaign(s): ${unknown.join(", ")}; known: ${Object.keys(ledger.campaigns).join(", ")}`);
  const calls = ids.reduce((a, id) => a + ledger.campaigns[id].calls, 0);
  return { calls, low: round(calls * ledger.rates_usd_per_call.low), high: round(calls * ledger.rates_usd_per_call.high) };
}

export const family = (model: string | undefined) => (model ?? "").split("/")[0].trim().toLowerCase();

/** Problems in the configuration. Values are never echoed: only names and what is wrong. */
export function checkConfig(env: Record<string, string | undefined>): string[] {
  const p: string[] = [];
  const key = env.OPENROUTER_API_KEY?.trim();
  if (!key) p.push("OPENROUTER_API_KEY is missing");
  else if (key === "sk-or-..." ) p.push("OPENROUTER_API_KEY is still the placeholder of .env.example");
  else if (!key.startsWith("sk-or-")) p.push("OPENROUTER_API_KEY does not have the OpenRouter format (sk-or-…)");
  if (!env.OPENROUTER_MODEL?.trim()) p.push("OPENROUTER_MODEL is missing");
  if (!env.OPENROUTER_VERIFIER_MODEL?.trim()) p.push("OPENROUTER_VERIFIER_MODEL is missing: every gap would go to human review");
  else if (family(env.OPENROUTER_VERIFIER_MODEL) === family(env.OPENROUTER_MODEL))
    p.push("OPENROUTER_VERIFIER_MODEL is of the same family as OPENROUTER_MODEL (verifier_same_family)");
  if (!env.OPENROUTER_VERIFIER_PROVIDER?.trim()) p.push("OPENROUTER_VERIFIER_PROVIDER is not pinned (provider fallback possible)");
  return p;
}

/** What is left under the cap if every dollar the account has used counts, whatever the ledger records. */
export function conservativeRemaining(cap: number, account: AccountInfo): number {
  return round(cap - account.total_usage);
}

/** Reasons not to go, from the budget and, when known, the key's own credit limit and the account's usage.
 *  With the account known, the estimate must fit BOTH readings: the ledger's and the account's (the lower one wins). */
export function budgetProblems(b: ReturnType<typeof budget>, est: ReturnType<typeof estimate>, key?: KeyInfo,
                               account?: AccountInfo): string[] {
  const p: string[] = [];
  if (account) {
    const cons = conservativeRemaining(b.cap, account);
    if (cons <= 0) p.push(`no budget left on the conservative reading (account usage ${round(account.total_usage)} of ${b.cap} USD)`);
    else if (est.high > cons) p.push(`high estimate ${est.high} USD exceeds the ${cons} USD left on the conservative reading (account usage counts)`);
    const credit = round(account.total_credits - account.total_usage);
    if (est.high > credit) p.push(`high estimate ${est.high} USD exceeds the ${credit} USD of credit left on the account`);
  }
  if (b.remaining <= 0) p.push(`no budget left under the cap (${b.spent} of ${b.cap} USD spent)`);
  else if (est.high > b.remaining) p.push(`high estimate ${est.high} USD exceeds the ${b.remaining} USD left under the cap`);
  if (key) {
    if (key.limit === null) p.push("the key has no credit limit: set one at or below the budget left before any paid call");
    else {
      const left = key.limit_remaining ?? round(key.limit - key.usage);
      if (left > b.remaining + 1e-9) p.push(`the key's remaining credit limit (${round(left)} USD) is above the ${b.remaining} USD left under the cap`);
      if (est.high > left) p.push(`high estimate ${est.high} USD exceeds the key's remaining limit (${round(left)} USD): the campaign could stop half-way`);
    }
  }
  return p;
}

export function parseAccountInfo(body: unknown): AccountInfo | undefined {
  const d = (body as { data?: Record<string, unknown> })?.data ?? {};
  const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
  return ok(d.total_credits) && ok(d.total_usage) ? { total_credits: d.total_credits, total_usage: d.total_usage } : undefined;
}

export function parseKeyInfo(body: unknown): KeyInfo {
  const d = (body as { data?: Record<string, unknown> })?.data ?? {};
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return { limit: num(d.limit), usage: num(d.usage) ?? 0, limit_remaining: num(d.limit_remaining) };
}

/** The per-million prices of the models named, from OpenRouter's public list. */
export function pricesFor(models: string[], list: unknown) {
  const data = ((list as { data?: { id: string; pricing?: { prompt?: string; completion?: string } }[] })?.data) ?? [];
  return Object.fromEntries(models.map((m) => {
    const e = data.find((x) => x.id === m);
    if (!e?.pricing) return [m, null];
    return [m, { input_per_million: round(Number(e.pricing.prompt) * 1e6), output_per_million: round(Number(e.pricing.completion) * 1e6) }];
  }));
}

async function main() {
  const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const has = (n: string) => process.argv.includes(`--${n}`);
  const ledger: Ledger = JSON.parse(readFileSync(arg("ledger") ?? "eval/budget-ledger.json", "utf8"));
  const ids = (arg("campaigns") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!ids.length) throw new Error("--campaigns is required, e.g. --campaigns p4-v3,p3-rerun");

  const b = budget(ledger);
  const est = estimate(ledger, ids);
  console.log(`budget: cap ${b.cap} USD, recorded ${b.spent}, left ${b.remaining}`);
  console.log(`campaigns ${ids.join(", ")}: ~${est.calls} calls, ${est.low}–${est.high} USD (estimate)`);
  console.log(`OPENROUTER_API_KEY: ${process.env.OPENROUTER_API_KEY?.trim() ? "present" : "missing"}`);
  const problems = checkConfig(process.env);

  if (has("prices")) {
    const models = [process.env.OPENROUTER_MODEL, process.env.OPENROUTER_VERIFIER_MODEL].filter((m): m is string => !!m);
    const res = await fetch("https://openrouter.ai/api/v1/models");
    if (!res.ok) problems.push(`public price list unavailable (HTTP ${res.status})`);
    else console.log("list prices (USD per million tokens, read now):", JSON.stringify(pricesFor(models, await res.json())));
  }
  let key: KeyInfo | undefined;
  if (has("check-key")) {
    if (!process.env.OPENROUTER_API_KEY?.trim()) problems.push("--check-key needs the key");
    else {
      const res = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY.trim()}` } });
      if (!res.ok) problems.push(`key check refused (HTTP ${res.status}): the key is invalid or revoked`);
      else {
        key = parseKeyInfo(await res.json());
        console.log(`key: credit limit ${key.limit ?? "none"}, used ${key.usage}, remaining ${key.limit_remaining ?? "n/a"} (USD)`);
      }
    }
  } else console.log("key limit: not checked (pass --check-key)");
  let account: AccountInfo | undefined;
  if (has("check-account")) {
    if (!process.env.OPENROUTER_API_KEY?.trim()) problems.push("--check-account needs the key");
    else {
      const res = await fetch("https://openrouter.ai/api/v1/credits", { headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY.trim()}` } });
      account = res.ok ? parseAccountInfo(await res.json()) : undefined;
      if (!account) problems.push(`account check failed (HTTP ${res.status}): cannot apply the conservative reading`);
      else console.log(`account: bought ${round(account.total_credits)}, used ${round(account.total_usage)} by all keys; ` +
        `left under the cap on the conservative reading ${conservativeRemaining(b.cap, account)} USD`);
      if (account && key?.limit !== null && key && (key.limit_remaining ?? 0) > conservativeRemaining(b.cap, account))
        console.log("note: the key's own limit is above the conservative reading; only the per-campaign stop of the harness enforces it");
    }
  }
  problems.push(...budgetProblems(b, est, key, account));

  if (problems.length) {
    console.log("NO-GO:"); for (const p of problems) console.log(`  - ${p}`);
    process.exit(1);
  }
  console.log(has("check-key") ? "GO: configuration, budget and key limit agree." : "GO for configuration and budget; run again with --check-key before the first paid call.");
}

if (process.argv[1]?.endsWith("paid-preflight.ts")) main().catch((e) => { console.error(String(e?.message ?? e)); process.exit(2); });
