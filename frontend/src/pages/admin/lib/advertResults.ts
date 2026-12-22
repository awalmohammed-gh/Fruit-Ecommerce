/**
 * An advert's daily totals as the columns of its chart, and its clicks in words. Module: pages/admin/lib.
 * Used by pages/admin/brands/AdvertResults.tsx. The server sends only days with a view or click; the days between are
 * filled in with nothing, and more than 31 days become weeks (seven days from the first one).
 */
import type { AdvertTotals } from "../../../frontApisRoute/brands";

export interface ResultColumn extends AdvertTotals { key: string; label: string; detail: string }
const DAY = 86_400_000, MOST_DAYS = 31;
const say = (time: number, options: Intl.DateTimeFormatOptions) => new Date(time).toLocaleDateString("en-GB", { timeZone: "UTC", ...options });

export function resultColumns(days: ({ day: string } & AdvertTotals)[]): ResultColumn[] {
  if (!days.length) return [];
  const time = (day: string) => Date.parse(`${day}T00:00:00Z`), first = time(days[0]!.day), last = time(days.at(-1)!.day);
  const span = (last - first) / DAY + 1, step = span > MOST_DAYS ? 7 : 1;
  const columns = Array.from({ length: Math.ceil(span / step) }, (_, index): ResultColumn => {
    const from = first + index * step * DAY, to = Math.min(from + (step - 1) * DAY, last);
    return {
      key: new Date(from).toISOString().slice(0, 10), label: say(from, { day: "numeric", month: "short" }), views: 0, clicks: 0,
      detail: from === to ? say(from, { weekday: "long", day: "numeric", month: "long" }) : `${say(from, { day: "numeric", month: "short" })} to ${say(to, { day: "numeric", month: "short" })}`,
    };
  });
  for (const { day, views, clicks } of days) {
    const column = columns[Math.floor((time(day) - first) / DAY / step)]!;
    column.views += views; column.clicks += clicks;
  }
  return columns;
}

/** "2.5" clicks for every 100 views, or "0" before anyone has seen it. */
export const clicksPer100 = ({ views, clicks }: AdvertTotals) => String(views ? Math.round((clicks / views) * 1000) / 10 : 0);
