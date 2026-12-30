import { api } from "./env.mjs";
import { clerk, setupClerkTestingToken } from "@clerk/testing/playwright";
// The users and organisations of §5.2, found by name: "Test A", "Test B", "Org1", "Org2", "Org3".
// Signing in uses Clerk's testing helpers (a sign-in token created with the secret key): no password is used or stored.
let cache;
export async function world() {
  if (cache) return cache;
  const users = await api("/users?limit=50"); const orgs = (await api("/organizations?limit=50")).data;
  const u = (n) => users.find((x) => `${x.first_name} ${x.last_name ?? ""}`.trim() === n);
  const o = (n) => orgs.find((x) => x.name === n).id;
  const email = (x) => x.email_addresses.find((e) => e.id === x.primary_email_address_id).email_address;
  cache = { A: { id: u("Test A").id, email: email(u("Test A")) }, B: { id: u("Test B").id, email: email(u("Test B")) },
            Org1: o("Org1"), Org2: o("Org2"), Org3: o("Org3") };
  return cache;
}
export async function signIn(page, who, org) {
  const w = await world();
  await setupClerkTestingToken({ page });
  await page.goto("/sign-in");
  await clerk.signIn({ page, emailAddress: w[who].email });
  await clerk.loaded({ page });
  if (org !== undefined) await setOrg(page, org === null ? null : w[org]);
}
export async function setOrg(page, id) {
  await page.waitForFunction(() => window.Clerk?.loaded === true, null, { timeout: 30_000 });
  await page.evaluate(async (id) => { await window.Clerk.setActive({ organization: id }); }, id);
}
export async function signOut(page) {
  await page.waitForFunction(() => window.Clerk?.loaded === true, null, { timeout: 30_000 });
  await page.evaluate(async () => { await window.Clerk.signOut({ redirectUrl: "/" }); });
  await page.waitForFunction(() => !window.Clerk?.user, null, { timeout: 30_000 });
  await page.waitForLoadState("load");
}
export const call = (page, url, init) => page.evaluate(async ([url, init]) => {
  const r = await fetch(url, { redirect: "manual", ...(init ?? {}) }); return [r.status, r.headers.get("location"), await r.text()];
}, [url, init]);
// Clerk Core 3 sets __session and a suffixed __session_<suffix>; the server reads either, so both must go.
export const dropSession = (page) => page.evaluate(() => {
  for (const c of document.cookie.split("; ")) { const n = c.split("=")[0]; if (/^__session(_|$)/.test(n)) document.cookie = `${n}=; Max-Age=0; path=/`; }
});
// Removes an organisation this suite created (item 3); refuses any organisation of §5.2.
export async function deleteTempOrg(id, name) {
  if (!/^E2E temp /.test(name)) throw new Error("refusing to delete an organisation this suite did not create");
  await api(`/organizations/${id}`, { method: "DELETE" });
}
export const findOrgByName = async (name) => (await api(`/organizations?limit=100&query=${encodeURIComponent(name)}`)).data.find((o) => o.name === name);
