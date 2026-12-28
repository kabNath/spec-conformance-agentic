// Write a parsed specification to Neo4j (clause graph) and Qdrant (fallback vectors). Used by scripts/ingest.ts; the embedder is
// injected so the integration tests run it against real databases without a paid call.
import { createHash } from "node:crypto";
import { parseSpec, PARSER_VERSION } from "./parser-3gpp";
import { driver, standardInfo } from "./clients/neo4j";
import { qdrant, ensureCollection, CLAUSE_COLLECTION, VECTOR_DIM } from "./clients/qdrant";

// Qdrant point IDs must be an unsigned integer or a UUID: derive a stable UUID so re-ingesting a clause overwrites its point.
export function pointId(key: string): string {
  const h = createHash("sha1").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export interface IngestInput {
  orgId: string; standardId: string; spec: string; version: string; release: string; text: string;
  embed: (texts: string[]) => Promise<number[][]>;
  /** Delete the clauses of this standard that are not in `text`. Off by default: `text` may be only a part of the specification. */
  prune?: boolean;
  /** Replace text that another organisation's verdicts rest on. Off by default: the clause graph is shared (docs/EVIDENCE_NAVIGATOR.md). */
  replaceShared?: boolean;
}
export interface IngestResult { clauses: number; stale: string[]; pruned: boolean; /** see ClauseTree.duplicates */ duplicates: string[] }

/** Clause nodes are shared by standard. Stop, before any write or paid embedding, if this would alter what another organisation reads. */
async function refuseSharedChange(i: IngestInput, nodes: { clause: string; title: string; text: string }[]): Promise<void> {
  await ensureCollection();
  const others = await qdrant().count(CLAUSE_COLLECTION, { exact: true, filter: {
    must: [{ key: "standardId", match: { value: i.standardId } }], must_not: [{ key: "orgId", match: { value: i.orgId } }] } });
  if (!others.count) return;
  const was = await standardInfo(i.standardId);
  if (was && (was.version !== i.version || was.release !== i.release || was.spec !== i.spec))
    throw new Error(`another organisation uses ${i.standardId} as ${was.spec} ${was.version} (${was.release}): nothing was written. ` +
      `Use a different standardId for ${i.version}, or pass --replace-shared if every organisation should get this one.`);
  const session = driver().session();
  try {
    const r = await session.run("MATCH (c:Clause {standardId:$sid}) RETURN c.clause AS clause, c.title AS title, c.text AS text", { sid: i.standardId });
    const next = new Map(nodes.map((n) => [n.clause, n]));
    const changed = r.records.filter((x) => {
      const n = next.get(x.get("clause"));
      return n ? n.text !== x.get("text") || n.title !== x.get("title") : !!i.prune;
    }).map((x) => String(x.get("clause")));
    if (changed.length) throw new Error(`another organisation uses ${i.standardId} and ${changed.length} clause(s) would change for it ` +
      `(${changed.slice(0, 8).join(", ")}${changed.length > 8 ? ", …" : ""}): nothing was written. Use a different standardId for another ` +
      `version of the text, or pass --replace-shared if every organisation should get this one.`);
  } finally { await session.close(); }
}

export async function ingestSpec(i: IngestInput): Promise<IngestResult> {
  const tree = parseSpec(i.text, i);
  const ids = [...new Set(tree.order)];
  if (!ids.length) throw new Error("no clause heading found: nothing was written (expected lines such as \"5.3.3<TAB>Title\")");

  if (!i.replaceShared) await refuseSharedChange(i, ids.map((id) => ({ clause: id, title: tree.nodes[id].title, text: tree.nodes[id].text })));

  // Embed first: if the provider fails, neither store has been touched.
  const vectors = await i.embed(ids.map((id) => `${id} ${tree.nodes[id].title}\n${tree.nodes[id].text.slice(0, 800)}`));
  if (vectors.length !== ids.length || vectors.some((v) => v.length !== VECTOR_DIM))
    throw new Error(`the embedder returned ${vectors.length} vectors for ${ids.length} clauses, or a size other than ${VECTOR_DIM}: nothing was written`);

  const nodes = ids.map((id) => { const n = tree.nodes[id]; return { clause: id, title: n.title, text: n.text, normative: n.normative }; });
  const edges = (pick: (id: string) => string[]) => ids.flatMap((id) => [...new Set(pick(id))].filter((t) => tree.nodes[t]).map((to) => ({ from: id, to })));
  const sid = i.standardId;

  const session = driver().session();
  let stale: string[];
  try {
    await session.run("CREATE INDEX clause_by_standard IF NOT EXISTS FOR (c:Clause) ON (c.standardId, c.clause)");
    stale = await session.executeWrite(async (tx) => {
      await tx.run(
        `UNWIND $nodes AS n MERGE (c:Clause {standardId:$sid, clause:n.clause})
         SET c.title = n.title, c.text = n.text, c.normative = n.normative`, { sid, nodes });
      // A re-ingested clause may have lost a reference: its old outgoing edges must not survive the new text.
      await tx.run("MATCH (c:Clause {standardId:$sid})-[r:CHILD|XREF]->() WHERE c.clause IN $ids DELETE r", { sid, ids });
      for (const [type, list] of [["CHILD", edges((id) => tree.nodes[id].children)], ["XREF", edges((id) => tree.nodes[id].xrefClauses)]] as const)
        await tx.run(
          `UNWIND $list AS e MATCH (a:Clause {standardId:$sid, clause:e.from}), (b:Clause {standardId:$sid, clause:e.to}) MERGE (a)-[:${type}]->(b)`,
          { sid, list });
      // Verdicts cite a version: it has to be the one that was read, not the one typed in a form.
      await tx.run("MERGE (s:Standard {standardId:$sid}) SET s.spec = $spec, s.version = $version, s.release = $release, s.parser = $parser, s.textSha256 = $sha",
        { sid, spec: i.spec, version: i.version, release: i.release, parser: PARSER_VERSION, sha: createHash("sha256").update(i.text, "utf8").digest("hex") });
      const r = await tx.run("MATCH (c:Clause {standardId:$sid}) WHERE NOT c.clause IN $ids RETURN c.clause AS clause", { sid, ids });
      const old = r.records.map((x) => String(x.get("clause")));
      if (i.prune && old.length) await tx.run("MATCH (c:Clause {standardId:$sid}) WHERE c.clause IN $old DETACH DELETE c", { sid, old });
      return old;
    });
  } finally { await session.close(); }

  await ensureCollection();
  const BATCH = 200; // a whole specification in one request exceeds Qdrant's default 32 MB body limit
  for (let k = 0; k < ids.length; k += BATCH)
    await qdrant().upsert(CLAUSE_COLLECTION, { wait: true, points: ids.slice(k, k + BATCH).map((id, j) => ({
      id: pointId(`${i.orgId}:${sid}:${id}`), vector: vectors[k + j], payload: { orgId: i.orgId, standardId: sid, clause: id } })) });
  if (i.prune && stale.length)
    await qdrant().delete(CLAUSE_COLLECTION, { wait: true, filter: { must: [
      { key: "standardId", match: { value: sid } }, { key: "clause", match: { any: stale } }] } });
  return { clauses: ids.length, stale, pruned: !!i.prune && stale.length > 0, duplicates: tree.duplicates };
}
