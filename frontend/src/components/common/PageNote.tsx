/**
 * PageNote: the box a page shows instead of its list: nothing here yet, please sign in, or it couldn't load. Module:
 * components/common; used by pages/Wishlist.tsx and pages/RecentlyViewed.tsx.
 * Props: icon, title, text, and one action: a link (to, with optional router state) or a button (onClick).
 */
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";

type Action = { label: string } & ({ to: string; state?: unknown } | { onClick: () => void });
const button = "mt-5 inline-flex min-h-11 items-center rounded-full bg-app-green px-6 text-ui-button font-semibold text-white hover:bg-app-green-light";

export default function PageNote({ icon: Icon, title, text, action, alert = false }: { icon: LucideIcon; title: string; text: string; action: Action; alert?: boolean }) {
  return (
    <section role={alert ? "alert" : undefined} className="rounded-3xl border border-app-border bg-white px-6 py-14 text-center">
      <Icon className="mx-auto size-10 text-app-orange-dark" aria-hidden="true" />
      <h2 className="mt-4 text-ui-section font-semibold text-app-green">{title}</h2>
      <p className="mt-2 text-ui-body text-app-text-light">{text}</p>
      {"to" in action
        ? <Link to={action.to} state={action.state} className={button}>{action.label}</Link>
        : <button type="button" onClick={action.onClick} className={button}>{action.label}</button>}
    </section>
  );
}
