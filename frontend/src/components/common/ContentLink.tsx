/**
 * ContentLink: a button link set by the admin in the site content. A store page ("/products") is a router link, a
 * home page section ("#categories") glides there instead of jumping, and another website opens in a new tab.
 * Module: components/common; used by the hero, banners and adverts. Props: to, className, children.
 */
import type { MouseEvent, ReactNode } from "react";
import { Link } from "react-router-dom";

// A link to a section on this page ("#categories") glides there instead of jumping. Only these clicks scroll
// smoothly; the page's own scroll-to-top calls stay instant. The section's scroll-margin keeps it clear of the
// sticky navbar.
function glideTo(event: MouseEvent<HTMLAnchorElement>, hash: string) {
  const target = document.getElementById(decodeURIComponent(hash.slice(1)));
  if (!target) return;
  event.preventDefault();
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  history.replaceState(history.state, "", hash);
}

// A button link set by the admin: a store page ("/products"), a home page section ("#categories")
// or another website (opens in a new tab).
export default function ContentLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  if (to.startsWith("/")) return <Link to={to} className={className}>{children}</Link>;
  if (to.startsWith("#")) return <a href={to} className={className} onClick={(event) => glideTo(event, to)}>{children}</a>;
  return <a href={to} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>;
}
