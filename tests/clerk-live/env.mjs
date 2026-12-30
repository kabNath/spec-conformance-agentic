// Loads .env.local (the one of docs/CLERK_NEXT16_VALIDATION.md §5.3, in the directory the suite is run from) into
// process.env (or the file named by CLERK_LIVE_ENV_FILE). Nothing here prints a key; failures name the HTTP status only.
import { readFileSync } from "node:fs";
for (const line of readFileSync(process.env.CLERK_LIVE_ENV_FILE ?? `${process.cwd()}/.env.local`, "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (!m) continue;
  process.env[m[1]] ??= m[2].replace(/^["']|["']$/g, "");
}
export const api = async (path, init = {}) => {
  // Clerk Backend API of the development instance, with its secret key (read-only calls: users, organisations).
  const r = await fetch(`https://api.clerk.com/v1${path}`, { ...init, headers: { authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`, "content-type": "application/json", ...(init.headers||{}) } });
  if (!r.ok) throw new Error(`${path} -> HTTP ${r.status}`); return r.json();
};

process.env.CLERK_PUBLISHABLE_KEY ??= process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
