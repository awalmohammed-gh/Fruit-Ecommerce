/**
 * The product page's photo gallery. Feature: storefront. Used by pages/ProductPage.tsx only.
 * Props: product (its main image and gallery). State: the photo shown. A native dialog shows the larger photo.
 * Product page redesign: the thumbnails sit in a row between previous and next arrows, which step through the photos.
 */
import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { ChevronLeft, ChevronRight, Expand, Leaf, X } from "lucide-react";
import type { Product } from "../../types";
import { sizedImage } from "../../utils/links";

/**
 * The product's photos: the main image first, then any extra photos from Admin → Products.  * One large photo,
 * thumbnails underneath when there's more than one (with previous and next arrows), and a larger view that opens
 * from the corner button.
 */
export default function ProductGallery({ product }: { product: Product }) {
  const photos = [product.image, ...(product.gallery ?? [])].filter(Boolean);
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const current = photos[Math.min(index, photos.length - 1)] ?? product.image;
  const available = product.stock > 0 || product.preorder?.state === "open";
  const many = photos.length > 1;
  const step = (by: number) => setIndex((value) => (value + by + photos.length) % photos.length);
  const label = (position: number) => `${product.name}, photo ${position + 1} of ${photos.length}`;

  // The larger view is a native modal dialog: it traps focus and closes with Esc on its own.
  const onDialogKey = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (!many) return;
    if (event.key === "ArrowRight") step(1);
    if (event.key === "ArrowLeft") step(-1);
  };
  const onDialogClick = (event: MouseEvent<HTMLDialogElement>) => { if (event.target === dialog.current) dialog.current.close(); };

  return (
    <>
      <div className="pd-stage">
        <img src={sizedImage(current, 120)} alt="" aria-hidden="true" className="pd-stage-fill" />
        <img key={current} src={sizedImage(current, 1000)} alt={many ? label(index) : `${product.name} product image`} fetchPriority={index === 0 ? "high" : "auto"}
          width={700} height={500} className={`pd-stage-img${available ? "" : " is-out"}`} />
        <div className="pd-badges">
          {product.isOrganic && <span className="pd-badge organic"><Leaf aria-hidden="true" />Organic</span>}
          {product.discount > 0 && <span className="pd-badge off">{product.discount}% Off</span>}
        </div>
        <button type="button" className="pd-expand" onClick={() => dialog.current?.showModal()} aria-label="View larger photo"><Expand aria-hidden="true" /></button>
      </div>

      {many && (
        <div className="pd-thumbs-row">
          <button type="button" className="pd-thumbs-arrow" onClick={() => step(-1)} aria-label="Previous photo"><ChevronLeft aria-hidden="true" /></button>
          <div className="pd-thumbs" role="group" aria-label="Product photos">
            {photos.map((photo, position) => (
              <button key={photo} type="button" className="pd-thumb" aria-current={position === index} aria-label={`Show photo ${position + 1} of ${photos.length}`} onClick={() => setIndex(position)}>
                <img src={sizedImage(photo, 200)} alt="" loading="lazy" decoding="async" width={100} height={66} />
              </button>
            ))}
          </div>
          <button type="button" className="pd-thumbs-arrow" onClick={() => step(1)} aria-label="Next photo"><ChevronRight aria-hidden="true" /></button>
        </div>
      )}

      <dialog ref={dialog} className="pd-lightbox" aria-label={`${product.name} photos`} onKeyDown={onDialogKey} onClick={onDialogClick}>
        <img src={sizedImage(current, 1600)} alt={many ? label(index) : `${product.name} product image`} />
        <button type="button" className="pd-lightbox-close" onClick={() => dialog.current?.close()} aria-label="Close"><X aria-hidden="true" /></button>
        {many && <>
          <button type="button" className="pd-lightbox-nav prev" onClick={() => step(-1)} aria-label="Previous photo"><ChevronLeft aria-hidden="true" /></button>
          <button type="button" className="pd-lightbox-nav next" onClick={() => step(1)} aria-label="Next photo"><ChevronRight aria-hidden="true" /></button>
          <p className="pd-lightbox-count" aria-live="polite">{index + 1} / {photos.length}</p>
        </>}
      </dialog>
    </>
  );
}
