/**
 * PromotionArt: the drawing on an empty Promotions page: a megaphone in front of a store page with a discount ticket.
 * Module: pages/admin/promotions. Drawn here, so no picture has to load. Decorative: hidden from screen readers.
 */
export default function PromotionArt({ className }: { className?: string | undefined }) {
  return (
    <svg viewBox="0 0 420 210" className={className} aria-hidden="true" focusable="false">
      <path d="M40 190C4 178-2 128 30 106c18-12 30-10 44-30C100 38 150 44 186 24c40-22 92-24 122 4 18 17 16 34 42 44 40 15 66 44 58 78-6 26-30 42-58 42H62c-8 0-15 0-22-2Z" fill="var(--art-blob)" />
      <g fill="none" stroke="#7fae6c" strokeWidth="3" strokeLinecap="round">
        <path d="M349 146c2-32 8-58 18-86" />
        <path d="M332 150c-1-20-5-36-14-52" stroke="#a9cb94" />
      </g>
      <g fill="#8dbb78">
        <path d="M366 62c-17-5-19-22-10-37 13 8 19 22 10 37Z" /><path d="M360 86c4-17 18-24 34-20-3 15-16 25-34 20Z" /><path d="M356 92c-16 0-24-12-22-28 14 2 24 13 22 28Z" /><path d="M351 118c6-15 20-21 35-15-5 14-19 22-35 15Z" />
        <path d="M349 122c-15-2-21-13-18-27 13 3 21 14 18 27Z" fill="#a9cb94" />
      </g>
      {/* The store page */}
      <rect x="152" y="34" width="192" height="148" rx="10" fill="#fdfef9" stroke="#3f7d42" strokeWidth="3" />
      <path d="M152 44a10 10 0 0 1 10-10h172a10 10 0 0 1 10 10v14H152Z" fill="#4c8b48" />
      <g fill="#eaf5de"><circle cx="168" cy="46" r="4" /><circle cx="181" cy="46" r="4" /><circle cx="194" cy="46" r="4" /></g>
      <rect x="198" y="72" width="130" height="52" rx="5" fill="#dcebca" />
      <path d="M212 124l28-32 17 18 27-28 34 42Z" fill="#7fae6c" /><circle cx="222" cy="86" r="6" fill="#f4c24d" />
      <rect x="190" y="136" width="92" height="8" rx="4" fill="#cfdfc1" /><rect x="190" y="152" width="64" height="8" rx="4" fill="#dfead4" />
      {/* The discount ticket */}
      <g transform="rotate(5 312 158)">
        <path d="M280 134h64a5 5 0 0 1 5 5v9a9 9 0 0 0 0 18v11a5 5 0 0 1-5 5h-64a5 5 0 0 1-5-5v-11a9 9 0 0 0 0-18v-9a5 5 0 0 1 5-5Z" fill="#1c5b33" />
        <g fill="none" stroke="#f5faee" strokeWidth="4" strokeLinecap="round"><path d="M323 146l-20 24" /><circle cx="303" cy="149" r="5" /><circle cx="322" cy="167" r="5" /></g>
      </g>
      {/* The megaphone */}
      <g fill="none" stroke="#4c8b48" strokeWidth="4" strokeLinecap="round"><path d="M112 66l-10-14" /><path d="M128 58l-5-17" /><path d="M99 80l-15-7" /><path d="M186 90l14-9" /><path d="M192 107l17-2" /><path d="M187 124l14 7" /></g>
      <path d="M78 146l21-7 13 42c2 7-2 12-8 14-7 2-13-1-15-8Z" fill="#174c2a" />
      <path d="M66 118l64-46 35 78-78 4Z" fill="#fbf8ec" />
      <path d="M66 118l-15 6c-9 4-13 14-9 23s14 13 23 9l22-2c-10-9-17-21-21-36Z" fill="#2f7a43" />
      <path d="M66 118l22-16c4 20 11 36 24 51l-25 1c-10-9-17-21-21-36Z" fill="#4c8b48" />
      <ellipse cx="148" cy="111" rx="17" ry="43" transform="rotate(-24 148 111)" fill="#174c2a" />
      <ellipse cx="151" cy="110" rx="10" ry="32" transform="rotate(-24 151 110)" fill="#2f7a43" />
      <circle cx="153" cy="110" r="7" fill="#fbf8ec" />
    </svg>
  );
}
