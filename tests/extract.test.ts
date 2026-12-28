// Requirement extraction with a scripted model reply: what survives of a malformed reply. No provider is called.
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ reply: undefined as unknown }));
vi.mock("../lib/clients/openrouter", () => ({ llmJSON: async () => h.reply }));
const extract = async () => (await import("../lib/graph/nodes/extract")).extractRequirements("doc", "d.txt");
beforeEach(() => { h.reply = undefined; });

describe("extractRequirements", () => {
  it("turns a numeric section into a string and drops a section that is not a label", async () => {
    h.reply = { requirements: [
      { requirement: "A", section: 3.4 }, { requirement: "B", section: "5.2 " }, { requirement: "C", section: { n: 1 } },
      { requirement: "D", section: "" }, { requirement: "E", section: Number.NaN }, { requirement: "F" }, { requirement: "G", section: "x".repeat(500) },
    ] };
    const r = await extract();
    expect(r.slice(0, 6)).toEqual([{ requirement: "A", section: "3.4" }, { requirement: "B", section: "5.2" }, { requirement: "C" },
      { requirement: "D" }, { requirement: "E" }, { requirement: "F" }]);
    expect(r[6].section).toHaveLength(64);
  });
  it("drops entries without text, and survives a reply that is not the expected object", async () => {
    h.reply = { requirements: [null, 7, "text", { requirement: "  " }, { requirement: 5 }, { requirement: "kept" }] };
    expect(await extract()).toEqual([{ requirement: "kept" }]);
    for (const reply of [null, [], "x", { requirements: "x" }, {}]) { h.reply = reply; expect(await extract(), JSON.stringify(reply)).toEqual([]); }
  });
  it("keeps the requirement text exactly as given (it is hashed into the run's manifest)", async () => {
    h.reply = { requirements: [{ requirement: " The UE shall X. ", section: "1" }] };
    expect((await extract())[0].requirement).toBe(" The UE shall X. ");
  });
});
