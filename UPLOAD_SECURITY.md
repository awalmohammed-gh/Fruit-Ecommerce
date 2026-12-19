# GreenFarm — Secure file uploads and malware protection

Every upload now goes through one pipeline. That covers product photos, logos, covers, hero banners, profile photos, favicons and seller verification documents. The pipeline checks what a file really is, rebuilds pictures from their pixels and inspects PDFs. It scans for malware when a scanner is configured. It stores only the checked copy, under a name the server chooses.

No check can prove that a file is free of malware. These are layers. Each one makes an attack harder, and the design assumes that one of them may be bypassed. Paths are relative to the workspace root.

## Audit of what existed before

| Upload | Before | Gap |
| --- | --- | --- |
| Admin images (products, content, favicon) | MIME type plus a magic-byte check. 2 MB limit. ICO allowed for favicons. | Original bytes were stored, with EXIF/GPS and any trailing data. No pixel limit. Predictable names were possible. |
| Seller product, logo and cover images | Same check. 2 MB (logo) and 5 MB (cover). Folder named after the vendor ID. | Same as above. Any picture on the store's Cloudinary account could be attached to any seller's listing. |
| Seller application logo and cover | Same check. Public ID `logo-<timestamp>`. | The name was predictable. The original bytes were stored. |
| Verification documents | `%PDF-` prefix or image magic bytes. 4 MB. Private ("authenticated") storage. | No PDF structure check. No scripts, attachments or encryption check. No malware scan. |
| Profile photos | MIME type plus magic bytes. 5 MB. | The original bytes were stored. Replaced photos were never deleted. |

## The pipeline

`backend/services/uploadSecurity.ts` (`checkUpload`) does the following, all in memory. Nothing reaches storage until every step has passed.

1. **Name.** The name is normalised first (NFKC), so a full-width `．exe` is read as `.exe`. Control characters, direction overrides (U+202E and the other bidi controls) and path separators are refused. A dangerous extension anywhere in the name is refused, so `invoice.pdf.exe` and `photo.php.jpg` both fail. The final extension must fit what the file really is.
2. **Format.** The real type comes from the bytes (`file-type`, plus signature checks for programs, scripts, HTML and SVG). Each category has an allowlist, and an unknown format is refused. The extension and the browser's declared type must both agree with the detected type.
3. **Structure.**
   - Images: the header must be within the pixel limit (40 MP) and the side limit (8000 px). The image must then decode completely (`sharp`, `failOn: 'error'`), so truncated and corrupted files fail.
   - PDFs go through `backend/services/pdfInspection.ts`:
     - the file must parse as a whole document (`pdf-lib`, strict);
     - it must have 1 to 20 pages;
     - it must not be encrypted or password-protected;
     - nothing in it may name JavaScript, an embedded or attached file, rich media, an XFA form, or a launch, remote, embedded-go-to, submit or import action.

     Names are read from the raw bytes, with `#xx` escapes decoded, and from the parsed objects. Compressed object streams are unpacked within a 64 MB budget. A stream that can't be unpacked is refused, never skipped.
4. **Malware scan** (`backend/services/malwareScanner.ts`). The file is scanned as it was uploaded, by ClamAV's daemon (`clamd`) over TCP using INSTREAM. The scanner is not part of the serverless function. Every file is also checked for the EICAR test signature, so the rejection path can be tested end to end.
5. **Rebuild.**
   - Pictures are decoded, turned upright (EXIF orientation applied), scaled to fit the category, and encoded again in the same format (JPEG with mozjpeg at q85, PNG, or WebP at q85). Transparency is kept; EXIF, GPS, comments and trailing data are dropped. The original bytes are never stored.
   - PDFs are written back by `pdf-lib`, which drops trailing data and earlier revisions.

The whole check has a 20-second limit. Only two files are checked at once per server instance, and the rest wait their turn. `sharp`'s cache is off.

### Scanning policy

| | Scanner configured and clean | Scanner finds something | Scanner fails or times out | No scanner configured |
| --- | --- | --- | --- | --- |
| Pictures | approved | refused | refused (503, "couldn't process this file securely") | approved: rebuilding is the protection |
| Documents | approved | refused | stored privately as **pending** | stored privately as **pending** |

A pending document is never public. An admin who opens one has to confirm. The page warns that the document hasn't passed a scan, and the opening is recorded with a reason in the application history or the seller's activity. A document that failed a scan is never opened.

Once `CLAMAV_HOST` is set, the existing 15-minute background sweep (`server.ts`, `serverless.ts`) scans pending documents (`scanPendingDocuments`). Clean documents become approved. An infected document is deleted from storage and removed from the application and business record, so the seller must send it again. Scans that stall are retried, up to ten attempts.

Documents uploaded before this change have no record, so they show as pending too.

## Storage, ownership and isolation

- `backend/services/uploadedFiles.ts` (`storeUpload`) uploads the rebuilt file under a random UUID with `overwrite: false`. The folder is chosen by the server and named after the vendor or user ID from the session. The file is recorded in `UploadedFile` (`backend/models/UploadedFile.ts`) with:
  - owner;
  - category;
  - storage ID;
  - size and dimensions or page count;
  - SHA-256 of the stored copy and of the original;
  - scan result;
  - status;
  - request ID.

  If the record can't be written, the stored file is deleted again.
- Status model: `pending`, `scanning`, `approved`, `rejected`, `failed`. Refused uploads never reach storage and are recorded in the security log instead.
- **Vendor isolation.** A new seller picture (product photos, logo, cover) must be a plain upload in that seller's own folder: `/<cloud>/image/upload/[v123/]greenfarm/vendors/<vendorId>/…`. The path has no transformations, so a URL can't pull another seller's file in as an overlay. Pictures already saved on the record may stay, which keeps older listings editable. Upload routes are under `vendorAuth`, so one seller can't upload to, replace or delete another seller's files. Deletions go through the owner's own records.
- Verification documents use Cloudinary `authenticated` delivery and have no public address. Admins get five-minute signed links, which are now marked `no-store` on both document routes.
- **Clean-up.** Replaced logos, covers and documents are deleted, as before. Replaced or removed profile photos are now deleted too, but only when the record shows that customer uploaded them. Product pictures are never deleted automatically, because orders keep showing the picture the shopper bought.
- **Quota.** Each owner may store at most 500 MB (`UPLOAD_VENDOR_QUOTA_MB`). Going over returns 409 with a plain message.

## Limits and abuse controls

| Category | Formats | Default limit |
| --- | --- | --- |
| `product-image` | JPG, PNG, WebP | 5 MB |
| `vendor-logo` | JPG, PNG, WebP | 3 MB |
| `vendor-cover` | JPG, PNG, WebP | 8 MB |
| `hero-banner` (content, banners, categories) | JPG, PNG, WebP | 8 MB |
| `profile-image` | JPG, PNG, WebP | 3 MB |
| `favicon` | JPG, PNG, WebP (ICO and SVG are no longer accepted) | 1 MB |
| `verification-document` | PDF, JPG, PNG | 10 MB |

Every limit can be changed with an environment variable; they are listed in `backend/.env.example` and `backend/config/uploadPolicies.ts`. `UPLOAD_REQUEST_LIMIT_MB` caps them all. It defaults to **4 MB on Vercel**, whose functions refuse request bodies over 4.5 MB before the app sees them. In production, the larger limits therefore only apply once the API runs somewhere without that cap.

The abuse controls are:

- one file per request, and at most five short text fields;
- the existing per-account upload rate limits;
- a lock of **10 refused files per account in 15 minutes**: after that, uploads answer 429 until the window ends;
- the concurrency limit and time limit described above.

## Logging

Each refusal is a `security` event `upload-rejected` with:

- the request ID (also returned as the `X-Request-Id` header on every response);
- the account type and ID;
- the vendor ID when in a seller workspace;
- `reason: "<category>:<reason code>"`;
- the time and path.

The file name and content are never logged. Every security event now carries the request ID and the signed-in account's ID.

## Frontend

- `GET /api/uploads/policies` returns the live formats and limits. `frontend/src/hooks/useUploadRule.ts` loads them once, and `frontend/src/utils/uploadRules.ts` holds the defaults, the pre-check and the shared messages.
- Every upload field uses these rules, and none hard-codes a size any more. That covers the admin image fields, product photos, categories and favicon, the seller workspace, seller onboarding and account settings. Each field checks the format and size before sending, uses the shared error messages, and can't be submitted twice.
- Every field shows upload progress, then "Checking file…" until the server answers. A picture appears only after the server has accepted it.
- Onboarding marks documents that are waiting for a scan. Admin document lists show the scan state and ask for confirmation before opening an unscanned document.

## Tests

`backend/tests/upload-security.test.ts` has 14 tests. They use safe fixtures generated in memory (`backend/tests/uploadFixtures.ts`), a few MZ bytes in place of a program, the EICAR test string, and a local fake clamd. The tests cover:

- valid JPEG, PNG and WebP: rebuilt, EXIF and GPS gone, rotation applied, alpha kept, random names, recorded;
- a program renamed `.jpg` or `.pdf`, scripts, HTML and SVG;
- mismatched extension or declared type, and unknown formats;
- double, dangerous, bidi and full-width file names;
- corrupted, oversized and pixel-bomb images, and a PHP payload after a PNG (accepted, payload removed);
- valid, broken, encrypted, too-long PDFs, and PDFs with an attachment, JavaScript or an escaped `/J#61vaScript` action;
- EICAR inside a PDF and after a PNG;
- a scanner that answers clean, finds malware, or is unreachable (images refused, documents pending);
- admin opening of pending, approved and rejected documents;
- the background scan of pending documents;
- cross-vendor uploads and use of another seller's picture, including through a transformation;
- more than one file per request, and the refused-upload lock;
- the security log fields;
- the policies endpoint.

`frontend/tests/upload-rules.test.ts` covers the browser checks. Existing tests now use real images and PDFs.

## Residual risks and follow-ups

- **No malware scanner runs in production yet.** Until `CLAMAV_HOST` points at a clamd service, verification documents stay pending and admins must confirm each opening. clamd needs a host that can run a daemon, such as a small container or VM, reachable only from the API.
- **Vercel's 4.5 MB body limit** keeps uploads at 4 MB in production. Larger files would need direct-to-storage uploads with a later server-side check, which is a different design.
- **ICO favicons are no longer accepted.** Existing favicons keep working; a new one must be PNG, JPG or WebP.
- **Pictures are not malware-scanned without a scanner.** Rebuilding from pixels removes embedded payloads, but it can't protect against a flaw in the image decoder itself. `sharp` and `libvips` should be kept up to date.
- **Rebuilt PDFs keep their pages as they are.** Only active content, attachments and encryption are refused, and the file is rewritten. A malicious page description could still target a reader bug, so the files stay private and admins open them only in up-to-date viewers.
