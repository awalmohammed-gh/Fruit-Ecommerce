/**
 * The four cards at the top of the Tax & money settings: what each part is set to now, as saved. Module: admin, finance.
 * Pressing one goes to its section. Props: settings; progress (null: it couldn't load, or there are no sellers yet).
 */
import { CalculatorIcon, ChevronRightIcon, FileTextIcon, LayersIcon, WalletIcon } from "lucide-react";
import Badge, { type Tone } from "../../../../components/admin/Badge";
import type { AgreementProgress, FinanceSettings } from "../../../../frontApisRoute/finance";
import { percentText } from "../../../../utils/commission";
import { date, plural } from "../../lib/format";
import styles from "./settings.module.css";

function goTo(id: string) {
  const section = document.getElementById(id);
  section?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  section?.focus({ preventScroll: true });
}

export default function SummaryCards({ settings, progress }: { settings: FinanceSettings; progress: AgreementProgress | null }) {
  const missing = progress ? progress.sellers - progress.accepted : 0;
  const start = settings.commissionStartsAt;
  const cards: { id: string; icon: typeof WalletIcon; title: string; tone: Tone; state: string; note: string }[] = [
    ...(progress ? [{ id: "agreement", icon: FileTextIcon, title: "Seller agreement", tone: missing ? "warning" as const : "success" as const,
      state: `${progress.accepted} of ${progress.sellers} accepted`, note: missing ? `${plural(missing, "seller")} still to accept` : "Every seller accepted" }] : []),
    { id: "tax", icon: CalculatorIcon, title: "Customer tax", tone: settings.taxEnabled ? "success" : "neutral", state: settings.taxEnabled ? `On: ${percentText(settings.taxRate)}` : "Off",
      note: settings.taxEnabled ? "Added at checkout" : "Customers don't pay tax" },
    { id: "commission", icon: LayersIcon, title: "Commission", tone: settings.commissionOn ? "success" : start ? "info" : "neutral", state: settings.commissionOn ? "On" : start ? "Scheduled" : "Off",
      note: start ? `${settings.commissionOn ? "Since" : "Starts on"} ${date(start)}` : "Sellers get their full price" },
    { id: "payouts", icon: WalletIcon, title: "Seller payouts", tone: settings.payoutsOpen ? "success" : "neutral", state: settings.payoutsOpen ? "Open" : "Closed",
      note: settings.payoutsOpen ? `Ready after ${plural(settings.holdDays, "day")}` : "Nobody can be paid yet" },
  ];
  return (
    <nav className={styles.summary} aria-label="Parts of this page">
      {cards.map(({ id, icon: Icon, title, tone, state, note }) => (
        <button key={id} type="button" className={styles.summaryCard} onClick={() => goTo(id)}>
          <Icon className={styles.summaryIcon} aria-hidden="true" />
          <span className={styles.summaryText}><b>{title}</b><Badge tone={tone}>{state}</Badge><span>{note}</span></span>
          <ChevronRightIcon className={styles.chevron} aria-hidden="true" />
        </button>
      ))}
    </nav>
  );
}
