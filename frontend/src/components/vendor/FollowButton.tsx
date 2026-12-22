/**
 * The Follow button and, after following, the question about notifications. Module: following stores.
 * Both take the result of hooks/useFollow.ts, so a page decides where each one sits (SellerCard.tsx, StoreCover.tsx).
 * FollowButton: "Follow" (with a plus) or "Following" (with a tick); pressing "Following" unfollows. aria-pressed
 * says which, and the accessible name names the store. FollowPrompt: "ask" offers to turn on notifications for new
 * products from followed stores; "on" confirms it and points to Account → Notifications, where phone notifications
 * are set up too. Styles in FollowButton.module.css.
 */
import { Link } from "react-router-dom";
import { BellRing, Check, Loader2, Plus } from "lucide-react";
import type { useFollow } from "../../hooks/useFollow";
import s from "./FollowButton.module.css";

type Follow = ReturnType<typeof useFollow>;

export function FollowButton({ follow, name, className = "" }: { follow: Follow; name: string; className?: string }) {
  const { following, busy, loading, toggle } = follow;
  return (
    <button type="button" className={`${s.follow} ${className}`} data-following={following || undefined} aria-pressed={following}
      aria-label={following ? `Following ${name}. Press to unfollow` : `Follow ${name}`} disabled={loading} aria-busy={busy || undefined} onClick={toggle}>
      {busy ? <Loader2 className={s.spin} aria-hidden="true" /> : following ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
      <span>{following ? "Following" : "Follow"}</span>
    </button>
  );
}

export function FollowPrompt({ follow, name }: { follow: Follow; name: string }) {
  if (!follow.prompt) return null;
  if (follow.prompt === "on") return (
    <p className={s.prompt} role="status">
      <BellRing aria-hidden="true" />
      <span>You'll get a notification when {name} adds new products. <Link to="/account/notifications">Notification settings</Link></span>
    </p>
  );
  return (
    <div className={s.prompt} role="status">
      <BellRing aria-hidden="true" />
      <div>
        <p>Get a notification when {name} adds new products?</p>
        <div className={s.promptActions}>
          <button type="button" className={s.turnOn} disabled={follow.busy} onClick={() => void follow.turnOnNotices()}>Turn on</button>
          <button type="button" className={s.notNow} onClick={follow.dismissPrompt}>Not now</button>
        </div>
      </div>
    </div>
  );
}
