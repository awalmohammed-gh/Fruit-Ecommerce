/**
 * PushQuestion: asks a signed-in person to turn notifications on for this device. Module: components/pwa; loaded and
 * placed by AppNotices, which decides on which pages and how often (pwa/pushQuestion.ts).
 *
 * It first checks what this device can do and asks the server whether push is switched on, and shows nothing when the
 * answer would lead nowhere: push off on the server, an old browser, or notifications blocked here. "Turn on" opens the
 * browser's own question (browsers only allow that after a press) and saves this device through enablePush. An iPhone
 * or iPad in Safari can't receive push, so it is told how to add GreenFarm to the Home Screen instead.
 *
 * Props: place (whose notices, for the words), onShown (it is on the screen, so AppNotices holds back the install
 * offer), onDone (answered). State: what to show, and whether it is being turned on.
 */
import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";
import toast from "../toast/toast";
import { pushApi, type PushStatus } from "../../frontApisRoute/push";
import { dismissInstallOffer } from "../../pwa/install";
import { browserEnvironment, currentSubscription, enablePush, permission, PushError, pushSupport } from "../../pwa/push";
import { askLater, NOT_NOW_DAYS, placeAccount, type PushPlace } from "../../pwa/pushQuestion";
import { InstallSteps } from "./InstallApp";
import NoticeCard, { NoticeButton } from "./NoticeCard";

const WORDS: Record<PushPlace, string> = {
  shopping: "Know when your order is confirmed, on its way and delivered, even when GreenFarm is closed.",
  business: "Know at once about new orders, low stock and payouts, even when GreenFarm is closed.",
  delivery: "Know at once when a delivery is given to you or changed, even when GreenFarm is closed.",
  admin: "Know at once about new orders, failed deliveries and payment problems, even when GreenFarm is closed.",
};
/** Where the switch is, for someone who changes their mind. */
const SETTINGS: Record<PushPlace, string> = {
  shopping: "My Account, Notifications", business: "Notifications in your seller menu", delivery: "your Profile", admin: "Settings, Notifications Settings",
};

interface PushQuestionProps { place: PushPlace; onShown: () => void; onDone: () => void }

export default function PushQuestion({ place, onShown, onDone }: PushQuestionProps) {
  const account = placeAccount(place);
  const [support] = useState(() => pushSupport(browserEnvironment()));
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [turningOn, setTurningOn] = useState(false);

  useEffect(() => {
    if ((support !== "supported" && support !== "ios-home-screen") || permission() === "denied") return;
    let open = true;
    const check = async () => {
      const subscription = support === "supported" ? await currentSubscription() : null;
      const answer = await pushApi(account).status(subscription?.endpoint ?? null);
      if (!open || !answer.available || answer.subscribed) return;
      setStatus(answer);
      onShown();
    };
    check().catch(() => { /* No answer (offline, signed out): nothing is asked this time. */ });
    return () => { open = false; };
  }, [account, support, onShown]);

  if (!status) return null;

  const notNow = () => {
    askLater(account, NOT_NOW_DAYS);
    // The same steps as the install offer: don't show them twice.
    if (support === "ios-home-screen") dismissInstallOffer();
    onDone();
  };
  const turnOn = async () => {
    setTurningOn(true);
    try {
      await enablePush(account, status);
      toast.success("Notifications are on", { description: `Change what you receive in ${SETTINGS[place]}.` });
    } catch (failure) {
      askLater(account, NOT_NOW_DAYS);
      const refused = failure instanceof PushError && (failure.code === "denied" || failure.code === "dismissed");
      if (refused) toast.info("Notifications stay off", { description: `You can turn them on later in ${SETTINGS[place]}.` });
      else toast.error("Notifications could not be turned on", { description: `Try again in ${SETTINGS[place]}.` });
    }
    onDone();
  };

  return (
    <NoticeCard label="Turn on notifications">
      <div className="flex items-start gap-3">
        <span className="size-10 shrink-0 grid place-items-center rounded-full bg-app-green text-white"><BellRing className="size-5" aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug">Turn on notifications?</p>
          <p className="mt-1 text-ui-caption text-app-text-light leading-relaxed">{WORDS[place]}</p>
          {support === "ios-home-screen" && <p className="mt-1.5 text-ui-caption text-app-text-light leading-relaxed">On iPhone and iPad they come through the app: <InstallSteps way="ios" name="GreenFarm" /> Then open GreenFarm from there and sign in.</p>}
        </div>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        {support === "ios-home-screen" ? <NoticeButton primary onClick={notNow}>Got it</NoticeButton> : <>
          <NoticeButton onClick={notNow} disabled={turningOn}>Not now</NoticeButton>
          <NoticeButton primary onClick={() => void turnOn()} disabled={turningOn}>{turningOn ? "Turning on..." : "Turn on"}</NoticeButton>
        </>}
      </div>
    </NoticeCard>
  );
}
