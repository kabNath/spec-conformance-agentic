import { inflateRawSync } from "node:zlib";

// Uploaded file -> text. Everything that would otherwise surface later as something else is refused here: an unreadable or
// scanned file used to produce an empty document, hence zero requirements, hence a run reported as complete.

export class DocumentError extends Error {
  constructor(readonly status: 413 | 415 | 422, message: string) { super(message); this.name = "DocumentError"; }
}

const MB = 1024 * 1024;
/** Per file (env MAX_UPLOAD_MB, default 20). */
export const maxUploadBytes = () => (Number(process.env.MAX_UPLOAD_MB) || 20) * MB;
/** Declared size of a .docx once unpacked. A few kB can declare gigabytes. */
const MAX_UNPACKED_BYTES = 300 * MB;

/** Sum of the sizes declared in a zip's central directory; null when there is none. The sizes are the file's own claim. */
export function zipUnpackedBytes(b: Buffer): number | null {
  const eocd = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (eocd < 0 || eocd + 22 > b.length) return null;
  let at = b.readUInt32LE(eocd + 16), total = 0;
  for (let n = b.readUInt16LE(eocd + 10); n > 0; n--) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== 0x02014b50) return null;
    total += b.readUInt32LE(at + 24);
    at += 46 + b.readUInt16LE(at + 28) + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return total;
}

/** Real unpacked size budget of a .docx (env MAX_DOCX_UNPACKED_MB, default 300). The declared sizes are only a claim. */
const maxUnpackedBytes = () => (Number(process.env.MAX_DOCX_UNPACKED_MB) || MAX_UNPACKED_BYTES / MB) * MB;
/** Pages of a PDF that are read (env MAX_PDF_PAGES, default 500); a longer PDF is refused, not silently cut. */
export const maxPdfPages = () => Math.max(1, Math.floor(Number(process.env.MAX_PDF_PAGES) || 500));

/**
 * Inflates every entry of a zip, without keeping the output, and stops as soon as the total exceeds `budget` bytes.
 * Returns false when the budget is exceeded, null when the archive cannot be walked (unknown method, damaged entry).
 * This measures what an entry really unpacks to, whatever its central directory claims (a zip bomb understates it).
 */
export function zipInflatesWithin(b: Buffer, budget: number): boolean | null {
  const eocd = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (eocd < 0 || eocd + 22 > b.length) return null;
  let at = b.readUInt32LE(eocd + 16), used = 0;
  for (let n = b.readUInt16LE(eocd + 10); n > 0; n--) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== 0x02014b50) return null;
    const method = b.readUInt16LE(at + 10), compressed = b.readUInt32LE(at + 20), local = b.readUInt32LE(at + 42);
    at += 46 + b.readUInt16LE(at + 28) + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
    if (local + 30 > b.length || b.readUInt32LE(local) !== 0x04034b50) return null;
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    if (start + compressed > b.length) return null;
    const data = b.subarray(start, start + compressed);
    const left = budget - used;
    if (method === 0) used += data.length;
    else if (method === 8) {
      try { used += inflateRawSync(data, { maxOutputLength: left + 1 }).length; }
      catch (e) { if (e instanceof RangeError || (e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") return false; return null; }
    } else return null;
    if (used > budget) return false;
  }
  return true;
}

/** Control characters other than tab, newline and carriage return. PostgreSQL refuses U+0000 in text, at the END of a run. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;

export async function documentText(name: string, buf: Buffer): Promise<string> {
  if (buf.length > maxUploadBytes()) throw new DocumentError(413, `"${name}" is larger than ${maxUploadBytes() / MB} MB`);
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";
  let text: string;
  if (ext === "pdf") {
    if (!buf.subarray(0, 1024).includes("%PDF-")) throw new DocumentError(415, `"${name}" is not a PDF file`);
    const limit = maxPdfPages();
    let parsed: { text: string; numpages: number };
    try { parsed = await (await import("pdf-parse")).default(buf, { max: limit }); }
    catch { throw new DocumentError(422, `"${name}" could not be read: the PDF is damaged or protected`); }
    if (parsed.numpages > limit) throw new DocumentError(413, `"${name}" has ${parsed.numpages} pages; at most ${limit} can be read`);
    text = parsed.text;
  } else if (ext === "docx") {
    const unpacked = zipUnpackedBytes(buf);
    if (unpacked === null) throw new DocumentError(415, `"${name}" is not a .docx file`);
    if (unpacked > maxUnpackedBytes()) throw new DocumentError(413, `"${name}" is too large once unpacked`);
    const within = zipInflatesWithin(buf, maxUnpackedBytes());
    if (within === false) throw new DocumentError(413, `"${name}" is too large once unpacked`);
    if (within === null) throw new DocumentError(422, `"${name}" could not be read: the document is damaged`);
    try { text = (await (await import("mammoth")).extractRawText({ buffer: buf })).value; }
    catch { throw new DocumentError(422, `"${name}" could not be read: the document is damaged`); }
  } else if (ext === "txt" || ext === "md") {
    try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); }
    catch { throw new DocumentError(415, `"${name}" is not UTF-8 text`); }
  } else throw new DocumentError(415, `"${name}": only .pdf, .docx, .txt and .md files can be read`);

  text = text.replace(CONTROL, "");
  if (!text.trim()) throw new DocumentError(422, `"${name}" contains no text${ext === "pdf" ? ": it may be a scan, which needs character recognition first" : ""}`);
  return text;
}
