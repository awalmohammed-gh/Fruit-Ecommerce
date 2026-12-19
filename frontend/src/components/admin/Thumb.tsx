/**
 * Thumb: a small product picture for workspace tables, with a placeholder icon when the picture fails to load.
 * Module: components/admin. Props: src, alt, size (pixels; the picture is fetched at twice that for sharp screens).
 */
import { useState } from "react";
import { ImageOffIcon } from "lucide-react";
import ui from "./ui.module.css";
import { sizedImage } from "../../utils/links";

export default function Thumb({ src, alt = "", size = 44 }: { src: string; alt?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size };
  if (!src || failed) return <span className={`${ui.thumb} ${ui.thumbFallback}`} style={style}><ImageOffIcon aria-hidden="true" /></span>;
  return <img src={sizedImage(src, size * 2)} alt={alt} className={ui.thumb} style={style} width={size} height={size} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}
