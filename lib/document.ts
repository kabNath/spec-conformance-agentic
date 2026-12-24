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

/** Control characters other than tab, newline and carriage return. PostgreSQL refuses U+0000 in text, at the END of a run. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;

export async function documentText(name: string, buf: Buffer): Promise<string> {
  if (buf.length > maxUploadBytes()) throw new DocumentError(413, `"${name}" is larger than ${maxUploadBytes() / MB} MB`);
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1].toLowerCase() ?? "";
  let text: string;
  if (ext === "pdf") {
    if (!buf.subarray(0, 1024).includes("%PDF-")) throw new DocumentError(415, `"${name}" is not a PDF file`);
    try { text = (await (await import("pdf-parse")).default(buf)).text; }
    catch { throw new DocumentError(422, `"${name}" could not be read: the PDF is damaged or protected`); }
  } else if (ext === "docx") {
    const unpacked = zipUnpackedBytes(buf);
    if (unpacked === null) throw new DocumentError(415, `"${name}" is not a .docx file`);
    if (unpacked > MAX_UNPACKED_BYTES) throw new DocumentError(413, `"${name}" is too large once unpacked`);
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
