/**
 * DayChart: how often an advert was seen, one bar for every day with its number on it. Module: promoteBrand.
 * Used by BrandResults.tsx. The day it was seen most is orange with a star; today is pale, because it isn't over yet.
 * The line above says the best day, or the day that is pointed at or tapped. A long advert scrolls sideways and opens
 * at its latest days. The same numbers are in the list below it (DayList.tsx), so screen readers get that instead.
 * Props: days (utils/brandResults.ts everyDay). State: the day pointed at.
 */
import { useEffect, useRef, useState } from "react";
import { StarIcon } from "lucide-react";
import { bestDay, times, type ResultDay } from "../../utils/brandResults";
import styles from "./BrandResults.module.css";

/** "980", "12.4K": short enough to stand on a bar. */
const short = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
const onBar = (views: number) => views < 10_000 ? views.toLocaleString("en-GH") : short.format(views);

export default function DayChart({ days }: { days: ResultDay[] }) {
  const [pointed, setPointed] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { scroller.current?.scrollTo({ left: scroller.current.scrollWidth }); }, [days.length]);
  const best = bestDay(days), top = best?.views ?? 1, shown = days.find((day) => day.key === pointed);
  return (
    <>
      <p className={styles.readout}>
        {!shown && best && <StarIcon aria-hidden="true" />}
        <span>{shown ? <><strong>{shown.name}</strong>: seen {times(shown.views)}, opened {times(shown.clicks)}{shown.today && " so far"}</>
          : best && <>{best.today ? "Today is your best day so far" : <>Your best day was <strong>{best.name}</strong></>}: seen {times(best.views)}</>}</span>
      </p>
      <div className={styles.chartScroll} ref={scroller} aria-hidden="true">
        <div className={styles.bars} onPointerLeave={() => setPointed(null)}>
          {days.map((day) => (
            <div key={day.key} className={`${styles.slot} ${day === best ? styles.best : ""} ${day.today ? styles.today : ""}`} onPointerEnter={() => setPointed(day.key)} onClick={() => setPointed(day.key)}>
              <div className={styles.track}>
                {day === best && <StarIcon className={styles.star} />}
                <span className={styles.barNumber}>{onBar(day.views)}</span>
                <span className={styles.bar} style={{ height: `${(day.views / top) * 100}%` }} />
              </div>
              <span className={styles.barDay}>{day.today ? "Today" : day.weekday}<span>{day.date}</span></span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
