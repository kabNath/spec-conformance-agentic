import { afterEach, describe, expect, it } from "vitest";
import { DocumentError, documentText, zipUnpackedBytes } from "../lib/document";
import { storageId } from "../lib/clients/cloudinary";

const status = (name: string, b: Buffer | string) => documentText(name, Buffer.from(b as string)).then(() => 200, (e) => (e instanceof DocumentError ? e.status : String(e)));
/** A zip with one entry that DECLARES `size` bytes; only the directory matters here. */
const zip = (size: number) => {
  const c = Buffer.alloc(46 + 1); c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(size, 24); c.writeUInt16LE(1, 28); c.write("a", 46);
  const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(1, 10); e.writeUInt32LE(0, 16);
  return Buffer.concat([c, e]);
};

describe("uploaded documents", () => {
  afterEach(() => { delete process.env.MAX_UPLOAD_MB; });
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

it("a stored document can neither replace another one nor choose its folder", () => {
  expect(storageId("../../org_b/spec v1.docx", "u1")).toBe("u1-spec_v1.docx");
  expect(storageId("..\\x\\..", "u1")).toBe("u1-document");
  expect(storageId("spec.docx", "u1")).not.toBe(storageId("spec.docx", "u2"));
});
