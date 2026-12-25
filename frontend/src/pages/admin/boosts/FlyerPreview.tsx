/**
 * FlyerPreview: the flyer as sellers will see it, on a computer or a phone. Module: pages/admin (Marketing).
 * Parent: FlyerSettings.tsx. It draws the sellers' own component (components/boosts/BoostFlyer.tsx) at the width of each
 * screen, so it can't differ from the real one; the computer view is made smaller when this page has less room.
 * State: which view, and how much room there is.
 */
import { useEffect, useRef, useState } from "react";
import { MonitorIcon, SmartphoneIcon } from "lucide-react";
import BoostFlyer from "../../../components/boosts/BoostFlyer";
import type { BoostFlyer as Flyer } from "../../../frontApisRoute/boosts";
import styles from "./boosts.module.css";

const VIEWS = [{ name: "Desktop", width: 1080, icon: MonitorIcon }, { name: "Mobile", width: 358, icon: SmartphoneIcon }];

export default function FlyerPreview({ flyer, off }: { flyer: Flyer; off: boolean }) {
  const [view, setView] = useState(VIEWS[0]!);
  const [room, setRoom] = useState(0);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setRoom(entry!.contentRect.width));
    watcher.observe(frame.current!);
    return () => watcher.disconnect();
  }, []);
  return (
    <div className={styles.preview}>
      <div className={styles.previewBar}>
        <p><b>Preview</b> {off ? "The flyer is off, so sellers don't see it now." : "How sellers see it on their Home page."}</p>
        <div className={styles.pills} role="group" aria-label="Preview size">
          {VIEWS.map((option) => (
            <button key={option.name} type="button" className={styles.pill} aria-pressed={view === option} onClick={() => setView(option)}><option.icon aria-hidden="true" /> {option.name}</button>
          ))}
        </div>
      </div>
      <div ref={frame} className={styles.previewFrame}>
        {room > 0 && <div style={{ width: view.width, zoom: Math.min(1, room / view.width) }}><BoostFlyer flyer={flyer} /></div>}
      </div>
    </div>
  );
}
