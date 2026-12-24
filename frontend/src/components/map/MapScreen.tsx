/**
 * MapScreen: a Google map over the whole page, without leaving GreenFarm. Module: components/map; used by the rider's
 * DirectionsButton and the customer's LiveMap.
 *
 * It is a native popover: Escape, an Android phone's back button or its Close button closes it, and the browser gives the
 * focus back. A browser too old for popovers still shows it, from the styles. The iframe's sandbox lets the map work but
 * not open other pages, so a tap on the map never leaves for the Google Maps app.
 * Google decides how its map moves inside another page: two fingers move and zoom it on a phone, the mouse on a computer.
 * Props: title, address (where the road ends), src (the map, or "" while it isn't known yet), waiting (the words until
 * then), note (a line above the map), menuBelow (the rider's bottom menu stays in view and works), onClose, and the
 * buttons as children.
 */
import { useCallback, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import styles from "./MapScreen.module.css";

interface Props {
  title: string; address: string; src: string; waiting: string; note?: string; menuBelow?: boolean; onClose: () => void; children?: ReactNode;
}

export default function MapScreen({ title, address, src, waiting, note, menuBelow = false, onClose, children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const show = useCallback((element: HTMLDivElement | null) => {
    box.current = element;
    if (element?.showPopover && !element.matches(":popover-open")) element.showPopover();
    element?.focus();
  }, []);
  // Hiding it tells onToggle, which tells onClose.
  const close = () => { if (box.current?.hidePopover) box.current.hidePopover(); else onClose(); };

  return createPortal(
    <div ref={show} popover="auto" role="dialog" aria-label={title} tabIndex={-1} className={styles.screen} data-menu-below={menuBelow}
      onToggle={(event) => { if (event.newState === "closed") onClose(); }}>
      <header>
        <p><strong>{title}</strong><span>{address}</span></p>
        <button type="button" onClick={close}><X aria-hidden="true" />Close</button>
      </header>
      <div className={styles.buttons}>{children}</div>
      {note && <p className={styles.note} role="status">{note}</p>}
      <div className={styles.map}>
        {/* Behind the map, so it shows only until Google's page has come. */}
        <small role="status">{src ? "Loading the map…" : waiting}</small>
        {src && <iframe title={title} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" src={src} />}
      </div>
    </div>, document.body);
}
