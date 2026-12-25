/** The card and buttons of the app's own notices (AppNotices, PushQuestion). Module: components/pwa. */
import type { ButtonHTMLAttributes, ReactNode } from "react";

export default function NoticeCard({ label, children, tone = "light" }: { label: string; children: ReactNode; tone?: "light" | "dark" }) {
  return (
    <section aria-label={label} className={`gf-notice pointer-events-auto rounded-2xl border p-4 shadow-[0_18px_40px_-20px_rgba(27,48,34,.45)] ${tone === "dark" ? "bg-app-green border-app-green text-white" : "bg-white border-app-border text-app-green"}`}>
      {children}
    </section>
  );
}

/** primary: the green button; without it, the quiet one beside it. */
export function NoticeButton({ primary = false, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return <button type="button" {...props} className={primary
    ? "h-10 px-5 inline-flex items-center justify-center gap-2 bg-app-green text-white text-ui-button font-semibold rounded-full hover:bg-app-green-light disabled:opacity-60 transition-colors"
    : "h-10 px-4 inline-flex items-center justify-center text-ui-button font-semibold rounded-full text-app-green hover:bg-app-cream-dark transition-colors"} />;
}
