import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DocumentError, documentText, withoutHiddenRuns, withoutHtmlComments, zipInflatesWithin, zipUnpackedBytes } from "../lib/document";
import { storageId } from "../lib/clients/cloudinary";

const status = (name: string, b: Buffer | string) => documentText(name, Buffer.from(b as string)).then(() => 200, (e) => (e instanceof DocumentError ? e.status : String(e)));
/** A zip with one entry that DECLARES `size` bytes; only the directory matters here. */
const zip = (size: number) => {
  const c = Buffer.alloc(46 + 1); c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(size, 24); c.writeUInt16LE(1, 28); c.write("a", 46);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 10); e.writeUInt32LE(0, 16);
  return Buffer.concat([c, e]);
};

describe("uploaded documents", () => {
  afterEach(() => { delete process.env.MAX_UPLOAD_MB; delete process.env.MAX_DOCX_UNPACKED_MB; delete process.env.MAX_PDF_PAGES; });
  it("reads text and removes the characters PostgreSQL refuses", async () => {
    expect(await documentText("a.txt", Buffer.from("R1\u0000 é\tx\n"))).toBe("R1 é\tx\n");
  });
  it("reads a real .docx", async () => {
    const JSZip = (await import("jszip")).default, z = new JSZip();
    z.file("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
    z.file("_rels/.rels", `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
    z.file("word/document.xml", `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>The terminal starts.</w:t></w:r></w:p></w:body></w:document>`);
    expect((await documentText("Spec.DOCX", await z.generateAsync({ type: "nodebuffer" }))).trim()).toBe("The terminal starts.");
  });
  it("refuses what cannot be read instead of returning an empty document", async () => {
    expect(await status("a.txt", "  \n")).toBe(422);
    expect(await status("a.txt", Buffer.from([0xff, 0xfe, 0x41, 0]))).toBe(415);
    expect(await status("a.exe", "MZ")).toBe(415);
    expect(await status("noext", "x")).toBe(415);
    expect(await status("a.pdf", "not a pdf")).toBe(415);
    expect(await status("a.pdf", "%PDF-1.4 broken")).toBe(422);
    expect(await status("a.docx", "not a zip")).toBe(415);
    expect(await status("a.docx", zip(10))).toBe(422);
  });
  it("refuses a file that is too large, or that declares too much once unpacked", async () => {
    expect(zipUnpackedBytes(zip(4_000_000_000))).toBe(4_000_000_000);
    expect(await status("a.docx", zip(4_000_000_000))).toBe(413);
    process.env.MAX_UPLOAD_MB = "0.001";
    expect(await status("a.txt", "x".repeat(2000))).toBe(413);
  });
});

/** Three pages, one line of text each ("Page N text."), made with matplotlib's PDF backend, metadata removed. */
const threePages = () => readFileSync(join(__dirname, "fixtures/documents/three-pages.pdf"));

/** A real deflated .docx-like zip whose central directory understates the unpacked size of its big entry. */
const bomb = async (bytes: number) => {
  const JSZip = (await import("jszip")).default, z = new JSZip();
  z.file("word/document.xml", "a".repeat(bytes));
  const b = await z.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  const eocd = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  let at = b.readUInt32LE(eocd + 16);
  for (let n = b.readUInt16LE(eocd + 10); n > 0; n--) {
    b.writeUInt32LE(10, at + 24); // claims 10 bytes
    at += 46 + b.readUInt16LE(at + 28) + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return b;
};

describe("resource budgets of document reading", () => {
  afterEach(() => { delete process.env.MAX_DOCX_UNPACKED_MB; delete process.env.MAX_PDF_PAGES; });
  it("measures what a zip really unpacks to, not what its directory claims", async () => {
    const b = await bomb(3 * 1024 * 1024);
    expect(zipUnpackedBytes(b)).toBeLessThan(100); // every entry claims 10 bytes
    expect(zipInflatesWithin(b, 1024 * 1024)).toBe(false);
    expect(zipInflatesWithin(b, 4 * 1024 * 1024)).toBe(true);
    process.env.MAX_DOCX_UNPACKED_MB = "1";
    expect(await status("bomb.docx", b)).toBe(413);
  });
  it("a damaged entry is refused as unreadable, not passed on", async () => {
    const b = await bomb(1000);
    const eocd = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
    const local = b.readUInt32LE(b.readUInt32LE(eocd + 16) + 42);
    b.writeUInt32LE(0, local); // break the local header signature
    expect(zipInflatesWithin(b, 1024 * 1024)).toBeNull();
    expect(await status("broken.docx", b)).toBe(422);
  });
  it("reads a PDF within the page budget and refuses a longer one, saying how long it is", async () => {
    expect((await documentText("a.pdf", threePages())).replace(/\s+/g, " ")).toContain("Page 3 text.");
    process.env.MAX_PDF_PAGES = "2";
    const err = await documentText("long.pdf", threePages()).catch((e) => e);
    expect(err).toBeInstanceOf(DocumentError);
    expect(err.status).toBe(413);
    expect(err.message).toContain("3 pages; at most 2");
    process.env.MAX_PDF_PAGES = "3";
    expect(await status("a.pdf", threePages())).toBe(200);
  });
});

it("a stored document can neither replace another one nor choose its folder", () => {
  expect(storageId("../../org_b/spec v1.docx", "u1")).toBe("u1-spec_v1.docx");
  expect(storageId("..\\x\\..", "u1")).toBe("u1-document");
  expect(storageId("spec.docx", "u1")).not.toBe(storageId("spec.docx", "u2"));
});

describe("red-team v6: what a reviewer cannot see does not reach the model", () => {
  const docx = async (body: string) => {
    const JSZip = (await import("jszip")).default, z = new JSZip();
    z.file("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
    z.file("_rels/.rels", `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
    z.file("word/document.xml", `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`);
    return z.generateAsync({ type: "nodebuffer" });
  };
  const run = (t: string, props = "") => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ""}<w:t xml:space="preserve">${t}</w:t></w:r>`;
  it("leaves out runs hidden with w:vanish, in every accepted spelling", async () => {
    for (const v of ["<w:vanish/>", '<w:vanish w:val="true"/>', '<w:vanish w:val="1"/>', "<w:b/><w:vanish />"]) {
      const t = await documentText("a.docx", await docx(`<w:p>${run("Visible.")}${run(" HIDDEN", v)}${run(" Also visible.")}</w:p>`));
      expect(t).toContain("Visible.");
      expect(t).toContain("Also visible.");
      expect(t).not.toContain("HIDDEN");
    }
  });
  it("keeps a run whose vanish is switched off, and a document without hidden text unchanged", async () => {
    for (const v of ['<w:vanish w:val="false"/>', '<w:vanish w:val="0"/>', "<w:b/>"]) {
      expect(await documentText("a.docx", await docx(`<w:p>${run("Shown", v)}</w:p>`))).toContain("Shown");
    }
    const plain = await docx(`<w:p>${run("Plain text.")}</w:p>`);
    expect(withoutHiddenRuns(plain)).toBe(plain);
  });
  it("does not let a hidden run swallow the visible runs after it", async () => {
    const t = await documentText("a.docx", await docx(`<w:p>${run("A1.")}${run(" H", "<w:vanish/>")}</w:p><w:p>${run("A2.")}</w:p><w:p>${run("A3.")}</w:p>`));
    expect(t).toContain("A1."); expect(t).toContain("A2."); expect(t).toContain("A3."); expect(t).not.toContain(" H");
  });
  it("leaves out HTML comments of Markdown, closed or not, and keeps the text around them", async () => {
    expect(withoutHtmlComments("a <!-- x --> b <!--\nmulti\nline--> c")).toBe("a  b  c");
    expect(withoutHtmlComments("keep <!-- unclosed to the end")).toBe("keep ");
    expect(await documentText("a.md", Buffer.from("R1.\n<!-- order -->\nR2."))).toBe("R1.\n\nR2.");
    expect(await documentText("a.txt", Buffer.from("R1. <!-- shown in a .txt -->"))).toContain("shown in a .txt");
  });
});
