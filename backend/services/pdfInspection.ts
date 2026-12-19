/**
 * PDF checks for verification documents. Module: uploads. Used by services/uploadSecurity.ts.
 *
 * A PDF can carry far more than pages: scripts, attached files, actions that open programs or other documents,
 * forms that send data away. Identity documents and certificates need none of that, so a PDF is accepted only when:
 *   - it parses as a whole document (pdf-lib, strict about broken objects) with 1 to UPLOAD_MAX_PDF_PAGES pages;
 *   - it is not encrypted or password-protected (it couldn't be checked, or opened by reviewers);
 *   - nothing in it, including objects packed into compressed object streams, names JavaScript, an embedded or
 *     attached file, rich media, an XFA form, or a launch, remote, embedded-go-to, submit or import action.
 * The names are read twice: from the raw bytes (with #xx escapes decoded, so /J#61vaScript is still JavaScript) and
 * from the parsed objects. Compressed object streams are unpacked within a fixed budget; one that can't be unpacked
 * that way is refused rather than skipped.
 * The stored copy is the document as pdf-lib writes it back: trailing data and earlier revisions are dropped.
 */
import { inflateSync } from "node:zlib";
import {
  EncryptedPDFError,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFStream,
  type PDFObject,
} from "pdf-lib";

export type PdfProblem =
  | "pdf-damaged"
  | "pdf-encrypted"
  | "pdf-too-many-pages"
  | "pdf-javascript"
  | "pdf-attachment"
  | "pdf-active-content"
  | "pdf-unsupported-structure";

export class PdfRejected extends Error {
  constructor(public problem: PdfProblem) {
    super(problem);
  }
}

// Names that mean active or hidden content, and what each one is reported as.
const NAMES: Record<string, PdfProblem> = {
  JS: "pdf-javascript",
  JavaScript: "pdf-javascript",
  EmbeddedFile: "pdf-attachment",
  EmbeddedFiles: "pdf-attachment",
  EF: "pdf-attachment",
  FileAttachment: "pdf-attachment",
  RichMedia: "pdf-active-content",
  RichMediaExecute: "pdf-active-content",
  XFA: "pdf-active-content",
  Launch: "pdf-active-content",
  GoToR: "pdf-active-content",
  GoToE: "pdf-active-content",
  SubmitForm: "pdf-active-content",
  ImportData: "pdf-active-content",
  Rendition: "pdf-active-content",
  Movie: "pdf-active-content",
  Sound: "pdf-active-content",
};
// Unpacked object streams, in total, per document.
const INFLATE_BUDGET = 64 * 1024 * 1024;

const decodeName = (raw: string) =>
  raw.replace(/#([0-9A-Fa-f]{2})/g, (_match, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );

/** The first dangerous name in a piece of PDF syntax. */
function nameProblem(text: string): PdfProblem | null {
  for (const match of text.matchAll(
    /\/((?:[^\s/<>[\]()%{}#]|#[0-9A-Fa-f]{2})+)/g,
  )) {
    const problem = NAMES[decodeName(match[1]!)];
    if (problem) return problem;
  }
  return null;
}

/**
 * The raw-bytes pass. Stream contents (page drawings, pictures) are blanked out, because binary data can contain any
 * byte sequence by chance; object streams, which hold real dictionaries, are unpacked and checked instead.
 */
function rawProblem(bytes: Buffer): PdfProblem | null {
  const text = bytes.toString("latin1");
  let outside = "";
  let budget = INFLATE_BUDGET;
  let position = 0;
  const streams = /\bstream(?:\r\n|\n|\r)/g;
  for (let match = streams.exec(text); match; match = streams.exec(text)) {
    const start = match.index + match[0].length;
    const end = text.indexOf("endstream", start);
    if (end < 0) throw new PdfRejected("pdf-damaged");
    // The stream's dictionary: everything since its "obj" keyword (nested dictionaries included).
    const dictionary = text.slice(
      Math.max(position, text.lastIndexOf("obj", match.index)),
      match.index,
    );
    outside += text.slice(position, match.index);
    if (/\/Type\s*\/ObjStm\b/.test(dictionary)) {
      // Only FlateDecode is unpacked here; anything else could hide dictionaries from this check.
      const filter =
        /\/Filter\s*(\[[^\]]*\]|\/\w+)/
          .exec(dictionary)?.[1]
          ?.replace(/[[\]\s]/g, "") ?? "";
      if (filter !== "/FlateDecode")
        throw new PdfRejected("pdf-unsupported-structure");
      let unpacked: Buffer;
      try {
        unpacked = inflateSync(bytes.subarray(start, end), {
          maxOutputLength: Math.max(1, budget),
        });
      } catch {
        throw new PdfRejected("pdf-unsupported-structure");
      }
      budget -= unpacked.length;
      outside += ` ${unpacked.toString("latin1")} `;
    }
    position = end + "endstream".length;
    streams.lastIndex = position;
  }
  outside += text.slice(position);
  if (/\/Encrypt\b/.test(outside)) throw new PdfRejected("pdf-encrypted");
  return nameProblem(outside);
}

/** The parsed-objects pass: every dictionary key and name value, nested ones included. */
function objectProblem(document: PDFDocument): PdfProblem | null {
  const seen = new Set<PDFObject>();
  const visit = (
    object: PDFObject | undefined,
    depth: number,
  ): PdfProblem | null => {
    if (!object || depth > 64 || seen.has(object)) return null;
    seen.add(object);
    if (object instanceof PDFName) return NAMES[object.decodeText()] ?? null;
    if (object instanceof PDFArray) {
      for (const item of object.asArray()) {
        const found = visit(item, depth + 1);
        if (found) return found;
      }
      return null;
    }
    const dict =
      object instanceof PDFDict
        ? object
        : object instanceof PDFStream
          ? object.dict
          : null;
    if (!dict) return null;
    for (const [key, value] of dict.entries()) {
      const found = NAMES[key.decodeText()] ?? visit(value, depth + 1);
      if (found) return found;
    }
    return null;
  };
  for (const [, object] of document.context.enumerateIndirectObjects()) {
    const found = visit(object, 0);
    if (found) return found;
  }
  return visit(document.context.trailerInfo.Root, 0);
}

/**
 * Checks one PDF and returns the copy to store.
 * @throws PdfRejected with the reason it was refused.
 */
export async function inspectPdf(
  bytes: Buffer,
  maxPages: number,
): Promise<{ buffer: Buffer; pages: number }> {
  if (
    !/^%PDF-[12]\.\d/.test(bytes.toString("latin1", 0, 8)) ||
    !bytes.includes("%%EOF")
  )
    throw new PdfRejected("pdf-damaged");
  const raw = rawProblem(bytes);
  if (raw) throw new PdfRejected(raw);
  let document: PDFDocument;
  try {
    document = await PDFDocument.load(bytes, {
      throwOnInvalidObject: true,
      updateMetadata: false,
    });
  } catch (error) {
    throw new PdfRejected(
      error instanceof EncryptedPDFError ? "pdf-encrypted" : "pdf-damaged",
    );
  }
  if (document.isEncrypted) throw new PdfRejected("pdf-encrypted");
  let pages: number;
  try {
    pages = document.getPageCount();
  } catch {
    throw new PdfRejected("pdf-damaged");
  }
  if (pages < 1) throw new PdfRejected("pdf-damaged");
  if (pages > maxPages) throw new PdfRejected("pdf-too-many-pages");
  const parsed = objectProblem(document);
  if (parsed) throw new PdfRejected(parsed);
  try {
    return {
      buffer: Buffer.from(
        await document.save({
          useObjectStreams: false,
          updateFieldAppearances: false,
        }),
      ),
      pages,
    };
  } catch {
    throw new PdfRejected("pdf-damaged");
  }
}
