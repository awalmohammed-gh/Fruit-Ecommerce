/**
 * Drawings for the Notification Center, as SVG so they stay sharp, follow the theme and cost no download.
 * HeroHills: the soft hills behind the heading. HeroBell: a ringing bell with a count. DevicesArt: a laptop and a
 * phone, beside "Push Notifications". All are decoration (aria-hidden); the words around them say everything.
 */
import s from "./center.module.css";

export function HeroHills() {
  return (
    <svg className={s.heroHills} viewBox="0 0 600 140" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 140 C120 70 220 60 330 92 C430 120 520 70 600 40 L600 140 Z" fill="var(--gf-accent-soft)" opacity="0.9" />
      <path d="M120 140 C240 96 340 104 430 118 C500 128 560 110 600 96 L600 140 Z" fill="var(--gf-accent)" opacity="0.08" />
    </svg>
  );
}

export function HeroBell({ count }: { count: number }) {
  const shown = count > 99 ? "99+" : String(count);
  return (
    <svg className={s.heroArt} viewBox="0 0 150 112" aria-hidden="true">
      <defs>
        <linearGradient id="nc-bell" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7cc957" />
          <stop offset="1" stopColor="#2f8a3c" />
        </linearGradient>
        <linearGradient id="nc-bell-shine" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g className={s.ray} stroke="#f4b52c" strokeWidth="6" strokeLinecap="round">
        <path d="M22 40 L36 46" /><path d="M18 62 L33 62" /><path d="M28 22 L39 32" />
      </g>
      <g className={s.swing}>
        <circle cx="75" cy="18" r="7" fill="#2f8a3c" />
        <path d="M75 22 C52 22 44 42 44 62 L44 76 L36 88 L114 88 L106 76 L106 62 C106 42 98 22 75 22 Z" fill="url(#nc-bell)" />
        <path d="M58 34 C52 44 51 56 51 66" stroke="url(#nc-bell-shine)" strokeWidth="7" strokeLinecap="round" fill="none" />
        <rect x="34" y="86" width="82" height="8" rx="4" fill="#2a7a35" />
        <circle cx="75" cy="100" r="9" fill="#f4b52c" />
      </g>
      {count > 0 && (
        <g>
          <circle cx="112" cy="22" r="15" fill="#e5484d" stroke="var(--gf-surface)" strokeWidth="4" />
          <text x="112" y="27" textAnchor="middle" fontSize={shown.length > 2 ? 10 : 13} fontWeight="800" fill="#fff" fontFamily="inherit">{shown}</text>
        </g>
      )}
    </svg>
  );
}

export function DevicesArt() {
  return (
    <svg className={s.pushArt} viewBox="0 0 112 84" aria-hidden="true">
      <rect x="10" y="10" width="72" height="48" rx="5" fill="#1f2a24" />
      <rect x="14" y="14" width="64" height="40" rx="2" fill="#f3f8f2" />
      <path d="M2 60 H90 L86 66 H6 Z" fill="#c9d3cc" />
      <path d="M46 22 C39 22 36 28 36 33 L36 39 L32 44 H60 L56 39 L56 33 C56 28 53 22 46 22 Z" fill="#43a047" />
      <circle cx="46" cy="47" r="3" fill="#f4b52c" />
      <rect x="70" y="26" width="34" height="56" rx="7" fill="#1f2a24" />
      <rect x="73" y="31" width="28" height="46" rx="3" fill="#ffffff" />
      <circle cx="87" cy="54" r="10" fill="#43a047" />
      <path d="M82 54 L86 58 L93 50" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
