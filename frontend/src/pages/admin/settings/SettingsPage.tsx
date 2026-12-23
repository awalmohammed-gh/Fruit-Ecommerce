/**
 * SettingsPage: the frame of Settings: a heading, the sections in their groups on the left and the open one beside them.
 * Module: pages/admin/settings. Parent: AdminSettings.tsx.
 * Props: icon, title, description, groups (the first section opens without ?section=) and render, which draws a section
 * and is told how to report unsaved changes.
 * The open section is in the address (?section=). A section opened once stays mounted, so unsaved edits survive switching;
 * the list marks them, and closing the tab asks first.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowUpRightIcon, type LucideIcon } from "lucide-react";
import ui from "../../../components/admin/ui.module.css";
import s from "./settings.module.css";

export interface SettingsSection<Id extends string> { id: Id; label: string; icon: LucideIcon; description: string }
export interface SettingsGroup<Id extends string> { title: string; sections: SettingsSection<Id>[] }
export type ReportDirty = (section: string, dirty: boolean) => void;
interface Props<Id extends string> {
  icon: LucideIcon; title: string; description: string;
  groups: SettingsGroup<Id>[]; render: (id: Id, onDirty: ReportDirty) => ReactNode;
}

export default function SettingsPage<Id extends string>({ icon: Icon, title, description, groups, render }: Props<Id>) {
  const [params, setParams] = useSearchParams();
  const sections = groups.flatMap((group) => group.sections);
  const active = sections.find((section) => section.id === params.get("section")) ?? sections[0]!;
  const [opened, setOpened] = useState(() => new Set([active.id]));
  if (!opened.has(active.id)) setOpened(new Set(opened).add(active.id));
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const reportDirty = useCallback<ReportDirty>((section, value) => setDirty((previous) => (previous[section] === value ? previous : { ...previous, [section]: value })), []);
  const anyDirty = Object.values(dirty).some(Boolean);

  // On narrower screens the section list scrolls sideways: keep the open section in view (sideways only).
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    const item = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !item || nav.scrollWidth <= nav.clientWidth) return;
    const left = item.getBoundingClientRect().left - nav.getBoundingClientRect().left + nav.scrollLeft, right = left + item.offsetWidth;
    if (left < nav.scrollLeft || right > nav.scrollLeft + nav.clientWidth) nav.scrollTo({ left: Math.max(0, left - 24) });
  }, [active.id]);

  // Warn before closing or reloading the tab with unsaved changes.
  useEffect(() => {
    if (!anyDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [anyDirty]);

  const open = (id: Id) => {
    setParams({ section: id });
    window.scrollTo({ top: 0 });
  };

  return (
    <>
      <header className={s.pageHeader}>
        <div className={s.pageTitle}>
          <span className={s.pageIcon} aria-hidden="true"><Icon /></span>
          <div><h1>{title}</h1><p className={s.pageDescription}>{description}</p></div>
        </div>
        <a href="/" target="_blank" rel="noreferrer" className={`${ui.button} ${ui.secondary}`}>View store <ArrowUpRightIcon aria-hidden="true" /></a>
      </header>

      <div className={s.layout}>
        <nav ref={navRef} aria-label={`${title} sections`} className={s.nav}>
          {groups.map((group) => <div key={group.title} className={s.navGroup}>
            <p className={s.navGroupLabel}>{group.title}</p>
            {group.sections.map((section) => (
              <button key={section.id} type="button" onClick={() => open(section.id)} aria-current={section.id === active.id ? "page" : undefined}
                className={`${s.navItem} ${section.id === active.id ? s.navActive : ""}`}>
                <section.icon aria-hidden="true" />
                {section.label}
                {dirty[section.id] && <><span className={s.navDot} aria-hidden="true" /><span className="sr-only"> (unsaved changes)</span></>}
              </button>
            ))}
          </div>)}
        </nav>
        <div className={s.workspace}>
          <div className={s.sectionHeading}>
            <div><h2>{active.label}</h2><p>{active.description}</p></div>
            {dirty[active.id] && <span className={s.draftLabel} role="status">Unsaved changes</span>}
          </div>
          {sections.filter(({ id }) => opened.has(id)).map(({ id }) => (
            <div key={id} className={s.section} data-settings-section={id} hidden={active.id !== id}>{render(id, reportDirty)}</div>
          ))}
        </div>
      </div>
    </>
  );
}
