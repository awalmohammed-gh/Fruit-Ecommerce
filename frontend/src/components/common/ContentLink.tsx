/**
 * ContentLink: a button link set by the admin in the site content. A store page ("/products") is a router link, a
 * home page section ("#deals") glides there instead of jumping, or opens the home page at it from any other page, and
 * another website opens in a new tab.
 * "#categories" was the home page's row of category circles; saved links to it now open the Categories page.
 * Module: components/common; used by the hero, banners and adverts. Props: to, className, children.
 */
import type { MouseEvent, ReactNode } from "react";
import { Link } from "react-router-dom";
import { categoriesPath } from "../../utils/categoryMenu";

// A link to a section on this page ("#deals") glides there instead of jumping. Only these clicks scroll
// smoothly; the page's own scroll-to-top calls stay instant. The section's scroll-margin keeps it clear of the
// sticky navbar. When the section isn't on this page, nothing is stopped and the link opens the home page at it.
function glideTo(event: MouseEvent<HTMLAnchorElement>, hash: string) {
  const target = document.getElementById(decodeURIComponent(hash.slice(1)));
  if (!target) return;
  event.preventDefault();
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  history.replaceState(history.state, "", hash);
}

// A button link set by the admin: a store page ("/products"), a home page section ("#deals")
// or another website (opens in a new tab).
export default function ContentLink({ to, className, children }: { to: string; className?: string; children: ReactNode }) {
  if (to === "#categories") return <Link to={categoriesPath()} className={className}>{children}</Link>;
  if (to.startsWith("/")) return <Link to={to} className={className}>{children}</Link>;
  if (to.startsWith("#")) return <Link to={`/${to}`} className={className} onClick={(event) => glideTo(event, to)}>{children}</Link>;
  return <a href={to} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>;
}
