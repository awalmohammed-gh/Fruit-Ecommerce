/** The store grants free delivery strictly above the configured threshold. */
export function deliveryProgress(subtotal:number,threshold:number) {
  const remaining=Math.max(0,Math.round((threshold-subtotal+0.01)*100)/100);
  return {remaining,percent:threshold>0 ? Math.max(0,Math.min(100,subtotal/threshold*100)) : 100};
}
