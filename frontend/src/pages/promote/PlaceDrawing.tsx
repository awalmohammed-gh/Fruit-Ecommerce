/**
 * PlaceDrawing: a small drawing of one GreenFarm page with the advert's own spot lit, so nobody has to imagine it.
 * Module: promote. Used on the plan cards (behind: how many more places the plan has, as pages behind this one) and in
 * "Where shoppers see it". Decoration only: the place's name always stands beside it.
 * Each drawing is a list of boxes [x, y, width, height] on a page of 160 × 104 whose top bar is the store's header.
 */
import type { Kind } from "./planRules";
import styles from "./Plans.module.css";

type Box = [x: number, y: number, width: number, height: number];
/** still: the page around it. lit: the advert. */
interface Drawing { still: Box[]; lit: Box[] }

const row = (y: number, height: number, count: number, from = 10, to = 150, gap = 6): Box[] => {
  const width = (to - from - gap * (count - 1)) / count;
  return Array.from({ length: count }, (_, index) => [from + index * (width + gap), y, width, height]);
};
const DRAWINGS: Record<Kind, Record<string, Drawing>> = {
  brand: {
    "home-banner": { lit: [[10, 22, 140, 38]], still: row(68, 28, 4) },
    "home-row": { lit: [[10, 50, 140, 20]], still: [...row(22, 22, 5), ...row(76, 20, 5)] },
    category: { lit: [[10, 34, 140, 18]], still: [[10, 22, 52, 6], ...row(58, 17, 4), ...row(80, 17, 4)] },
  },
  product: {
    home: { lit: row(64, 32, 1, 10, 41), still: [[10, 22, 140, 26], [10, 54, 46, 5], ...row(64, 32, 3, 46, 150, 5)] },
    category: { lit: row(32, 28, 1, 10, 41), still: [[10, 22, 52, 5], ...row(32, 28, 3, 46, 150, 5), ...row(68, 28, 4, 10, 150, 5)] },
    search: { lit: [[10, 38, 66, 24]], still: [[84, 38, 66, 24], [30, 22, 100, 9], ...row(70, 26, 4)] },
    detail: { lit: [[10, 72, 31, 25]], still: [[10, 22, 58, 40], [76, 24, 62, 7], [76, 36, 40, 6], [76, 50, 34, 11], ...row(72, 25, 3, 46, 150, 5)] },
    suggest: { lit: [[34, 38, 92, 13]], still: [[28, 20, 104, 12], [34, 56, 70, 6], [34, 68, 82, 6], [34, 80, 58, 6]] },
  },
  store: {
    home: { lit: [[10, 52, 140, 44]], still: [[10, 22, 140, 24]] },
    vendors: { lit: [[10, 22, 66, 32]], still: [[84, 22, 66, 32], ...row(62, 34, 3)] },
    vendorsearch: { lit: [[10, 38, 140, 20]], still: [[30, 22, 100, 9], [10, 64, 140, 14], [10, 83, 140, 14]] },
    suggest: { lit: [[34, 38, 92, 13]], still: [[28, 20, 104, 12], [34, 56, 70, 6], [34, 68, 82, 6], [34, 80, 58, 6]] },
  },
};
const boxes = (list: Box[], className: string) => list.map(([x, y, width, height]) => <rect key={`${x} ${y}`} x={x} y={y} width={width} height={height} rx="3" className={className} />);

export default function PlaceDrawing({ kind, place, behind = 0 }: { kind: Kind; place: string; behind?: number }) {
  const drawing = DRAWINGS[kind][place];
  if (!drawing) return null;
  const back = Math.min(behind, 2);
  return (
    <svg className={styles.drawing} viewBox={`0 0 ${160 + back * 9} ${104 + back * 9}`} aria-hidden="true">
      {Array.from({ length: back }, (_, index) => back - index).map((step) => <rect key={step} x={step * 9} y={(back - step) * 9} width="160" height="104" rx="8" className={step === 2 ? styles.farSheet : styles.nearSheet} />)}
      <g transform={`translate(0 ${back * 9})`}>
        <rect width="160" height="104" rx="8" className={styles.sheet} />
        <path d="M0 14V8a8 8 0 0 1 8-8h144a8 8 0 0 1 8 8v6z" className={styles.sheetBar} />
        <rect x="10" y="5" width="22" height="4" rx="2" className={styles.sheetMark} />
        {boxes(drawing.still, styles.still!)}
        {boxes(drawing.lit, styles.lit!)}
      </g>
    </svg>
  );
}
