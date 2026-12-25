/** A small drawing of a GreenFarm truck on a hill, behind the calculator's answer. Decoration only. Module: pages/admin/delivery/pricing. */
import styles from "./pricing.module.css";

export default function Truck() {
  return (
    <svg className={styles.truck} viewBox="0 0 240 130" aria-hidden="true" focusable="false">
      <path className={styles.hillFar} d="M40 130c10-34 42-40 62-30 8-42 44-66 78-54 20-20 48-14 60 2v82z" />
      <path className={styles.hill} d="M0 130c34-26 74-22 104-12 34-24 92-30 136-14v26z" />
      <ellipse cx="146" cy="117" rx="82" ry="5" fill="#0b2a17" opacity=".18" />
      <path d="M72 82l12-24c2-4 5-6 10-6h22v54H70c-3 0-5-2-5-5V92c0-6 3-9 7-10z" fill="#f4faf3" stroke="#cfe0cd" />
      <path d="M82 80l9-18c1-2 3-3 5-3h11v21z" fill="#9fc6b4" />
      <path d="M65 94h8v6h-8z" fill="#f5b83d" />
      <rect x="116" y="38" width="108" height="68" rx="5" fill="#17733a" />
      <path d="M116 88h108v13a5 5 0 0 1-5 5H116z" fill="#0f5529" />
      <g transform="translate(170 65)"><circle r="17" fill="#fff" />
        <path d="M9-7A11 11 0 1 0 10 3H1" fill="none" stroke="#17733a" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M-5 5C-6-3 0-9 11-10 11 0 4 6-5 5z" fill="#58b368" /></g>
      {[92, 194].map((x) => <g key={x} transform={`translate(${x} 107)`}><circle r="12" fill="#16241b" /><circle r="5.5" fill="#dfe9df" /></g>)}
    </svg>
  );
}
