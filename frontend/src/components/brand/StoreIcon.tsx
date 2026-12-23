/**
 * StoreIcon: the store's logo mark, shown next to the "GreenFarm" name wherever the brand appears (headers, footers,
 * sign-in pages, the workspaces). Module: components/brand. It is the favicon saved in Admin → Storefront → Search &
 * sharing, or the built-in icon. Props: size, tile (a white tile behind it for dark backgrounds), className.
 */
import { useSiteContent } from "../../hooks/useSiteContent";
import { sizedImage } from "../../utils/links";

// The store's built-in icon, shown when no favicon is saved (the same file index.html uses).
const BUILT_IN = "/favicon.png";

interface StoreIconProps {
  /** Width and height in pixels. */
  size?: number;
  /** Put the icon on a small white tile, so any logo stays visible on a dark background. */
  tile?: boolean;
  className?: string;
}

/**
 * The store's logo mark: the favicon saved in Admin → Storefront → Search & sharing, or the built-in icon.
 * Shown next to the "GreenFarm" name wherever the brand appears. Until the settings arrive the space is held
 * empty, so a page never flashes the built-in icon and then swaps to the saved one.
 */
export default function StoreIcon({ size = 36, tile = false, className = "" }: StoreIconProps) {
  const { data, error } = useSiteContent();
  const src = data ? data.seo?.favicon || BUILT_IN : error ? BUILT_IN : null;
  return (
    <span aria-hidden="true" className={`inline-grid place-items-center shrink-0 overflow-hidden ${tile ? "bg-white shadow-sm" : ""} ${className}`}
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.26), padding: tile ? Math.round(size * 0.14) : 0 }}>
      {src && <img src={sizedImage(src, size * 2)} alt="" width={size} height={size} decoding="async" className="w-full h-full object-contain" />}
    </span>
  );
}
