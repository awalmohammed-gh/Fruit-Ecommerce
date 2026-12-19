/**
 * Panel: the card that holds a section of a workspace screen (shared component: dashboard layouts). Module:
 * components/admin. Props: title, description, actions, icon (a small tile before the title), flush (content runs edge
 * to edge, for tables), id, className, children.
 */
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import ui from "./ui.module.css";

interface PanelProps {
  title?: string; description?: ReactNode; actions?: ReactNode; children: ReactNode;
  /** Content runs edge to edge (tables, toolbars) instead of being padded. */
  flush?: boolean; id?: string; className?: string;
  /** A small tinted icon tile before the title (the Settings cards use this). */
  icon?: LucideIcon;
}

export default function Panel({ title, description, actions, children, flush, id, className = "", icon: Icon }: PanelProps) {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section id={id} className={`${ui.panel} ${flush ? ui.panelFlush : ""} ${className}`} aria-labelledby={headingId}>
      {title && (
        <div className={`${ui.panelHeader} ${Icon ? ui.panelHeaderIcon : ""}`}>
          {Icon && <span className={ui.panelIcon} aria-hidden="true"><Icon /></span>}
          <div className={ui.panelHeading}>
            <h2 id={headingId} className={ui.panelTitle}>{title}</h2>
            {description && <p className={ui.panelDescription}>{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {flush ? children : <div className={ui.panelBody}>{children}</div>}
    </section>
  );
}
