/** The money axis of the column charts. Module: pages/admin/lib. Used by RevenueChart and the Revenue page's IncomeTrends. */

/** Round steps: 0, 250, 500… never 0, 237, 474. `top` is the last step, so a column's height is its share of `top`. */
export function axisScale(max: number) {
  if (max <= 0) return { top: 100, ticks: [0, 25, 50, 75, 100] };
  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].find((factor) => rough <= factor * magnitude)! * magnitude;
  const top = Math.ceil(max / step) * step;
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step) };
}
