/**
 * Safe upload fixtures, made in memory when the tests start (no real malware anywhere): real JPEG, PNG and WebP
 * pictures (sharp), real PDFs (pdf-lib), and harmful-looking files that are harmless: a few "MZ" bytes standing in for
 * a Windows program, a shell script, an SVG with a script, PDFs with an attachment, JavaScript or a password, and the
 * standard EICAR antivirus test file. Used by tests/upload-security.test.ts and the other upload tests.
 */
import { PDFDocument, PDFString } from "pdf-lib";
import sharp from "sharp";

const picture = (width: number, height: number, channels: 3 | 4 = 3) =>
  sharp({
    create: {
      width,
      height,
      channels,
      background:
        channels === 4 ? { r: 40, g: 160, b: 90, alpha: 0.5 } : "#2f9e5b",
    },
  });

/** A JPEG with EXIF data (a camera, GPS position and a rotation), like one straight from a phone. */
export const jpeg = await picture(64, 48)
  .jpeg()
  .withExif({
    IFD0: { Make: "TestPhone", Model: "Fixture 1" },
    IFD3: { GPSLatitudeRef: "N", GPSLatitude: "5/1 33/1 0/1" },
  })
  .withMetadata({ orientation: 6 })
  .toBuffer();
export const png = await picture(32, 32, 4).png().toBuffer();
export const webp = await picture(40, 40).webp().toBuffer();
/** About 144 million pixels, but under half a megabyte: a decompression bomb in miniature. */
export const hugePng = await sharp({
  create: { width: 12_000, height: 12_000, channels: 3, background: "#ffffff" },
})
  .png({ compressionLevel: 9 })
  .toBuffer();
/** A JPEG cut off part-way through. */
export const truncatedJpeg = jpeg.subarray(0, Math.floor(jpeg.length * 0.6));
/** A real PNG with a PHP script after its last chunk (a "polyglot" file). */
export const pngWithTrailer = Buffer.concat([
  png,
  Buffer.from('<?php system($_GET["c"]); ?>'),
]);

/** The first bytes of a Windows program, nothing more. */
export const exe = Buffer.concat([
  Buffer.from("MZ"),
  Buffer.alloc(62),
  Buffer.from("PE\0\0"),
  Buffer.alloc(200, 0x90),
]);
export const script = Buffer.from("#!/bin/sh\necho hello\n");
export const svg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
);
// Split so this file itself isn't flagged by antivirus software.
export const eicar = Buffer.from(
  [
    "X5O!P%@AP[4\\PZX54(P^)7CC)7}$",
    "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*",
  ].join(""),
);

async function document(
  pages = 1,
  change?: (doc: PDFDocument) => void | Promise<void>,
  useObjectStreams = true,
) {
  const doc = await PDFDocument.create();
  for (let index = 0; index < pages; index += 1)
    doc
      .addPage([200, 200])
      .drawText(`Page ${index + 1}`, { x: 20, y: 100, size: 12 });
  await change?.(doc);
  return Buffer.from(await doc.save({ useObjectStreams }));
}
export const pdf = await document();
export const longPdf = await document(25);
export const pdfWithAttachment = await document(1, (doc) =>
  doc.attach(Buffer.from("hidden"), "notes.txt", { mimeType: "text/plain" }),
);
export const pdfWithJavaScript = await document(1, (doc) => {
  doc.addJavaScript("greeting", 'app.alert("hello")');
});
/** JavaScript as an "open" action, with its name escaped (#61 is "a") to slip past a plain text search. */
export const pdfWithEscapedAction = Buffer.from(
  (await document(1, undefined, false))
    .toString("latin1")
    .replace(
      "/Type /Catalog",
      "/Type /Catalog /OpenAction << /S /J#61vaScript /JS (app.alert\\(1\\)) >>",
    ),
  "latin1",
);
/** A PDF whose trailer names an encryption dictionary, as password-protected PDFs do. */
export const encryptedPdf = await (async () => {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  const encrypt = doc.context.obj({
    Filter: "Standard",
    V: 2,
    R: 3,
    Length: 128,
    P: -4,
    O: PDFString.of("o".repeat(32)),
    U: PDFString.of("u".repeat(32)),
  });
  doc.context.trailerInfo.Encrypt = doc.context.register(encrypt);
  return Buffer.from(await doc.save());
})();
/** Starts like a PDF but isn't one. */
export const brokenPdf = Buffer.from(
  "%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R >>\nthis is not a pdf\n%%EOF\n",
);

/** A real moving GIF: every frame another colour. */
export async function movingGif(width: number, height: number, frames: number) {
  const raw = Buffer.alloc(width * height * frames * 3);
  for (let at = 0; at < raw.length; at += 3) raw[at] = Math.floor(at / 3 / (width * height)) * 37 % 256;
  return sharp(raw, { raw: { width, height: height * frames, channels: 3, pageHeight: height } })
    .gif({ delay: Array<number>(frames).fill(200) }).toBuffer();
}
