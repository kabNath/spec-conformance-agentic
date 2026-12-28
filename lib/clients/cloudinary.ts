// Cloudinary — raw uploaded document storage (spec PDFs, impl docs) + delivery.
// Optional: if CLOUDINARY_URL isn't a real `cloudinary://key:secret@cloud` URL
// (e.g. the placeholder in .env.local), uploads are skipped instead of crashing
// the importing route at module-load time. Storage here is best-effort archival.
//
// The cloudinary SDK parses CLOUDINARY_URL at *require* time, so a placeholder value
// throws just by importing it. We therefore load it lazily, only when a valid URL is
// present — an unconfigured deployment simply skips archival.
const CLOUDINARY_URL = process.env.CLOUDINARY_URL ?? "";
/**
 * Name under which a document is stored. The raw file name used to be the id: a second upload of "spec.docx" replaced the
 * file an earlier run was made from, and slashes in the name chose the folder.
 */
export function storageId(filename: string, unique: string): string {
  const base = (filename.split(/[\\/]/).pop() ?? "").replace(/[^\w.-]+/g, "_").replace(/^\.+/, "").slice(-80);
  return `${unique}-${base || "document"}`;
}
const configured = /^cloudinary:\/\/[^<>\s:]+:[^<>\s@]+@[^<>\s]+$/.test(CLOUDINARY_URL);

export async function uploadDoc(buffer: Buffer, filename: string, orgId: string): Promise<string | null> {
  if (!configured || orgId === "org_demo_local") return null; // storage not configured (or local demo org: nothing leaves the machine) — skip archival, run proceeds
  const { v2: cloudinary } = await import("cloudinary");
  cloudinary.config({ secure: true }); // reads CLOUDINARY_URL from env
  return new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        // "authenticated": only a signed URL opens the file. The one returned here is signed, so it is as sensitive as the document.
        { resource_type: "raw", type: "authenticated", folder: `conformance/${orgId}`, public_id: storageId(filename, crypto.randomUUID()), overwrite: false },
        (err, res) => (err || !res ? reject(err) : resolve(res.secure_url))
      )
      .end(buffer);
  });
}
