/**
 * The customer's notifications as a page (/notifications), inside the customer account: where the phone's Account menu
 * leads, since phones have no bell in the header. Same list and actions as the bell (NotificationList), and the same
 * store, so the counts always agree. Feature: notifications.
 */
import { Link, useOutletContext } from "react-router-dom";
import NotificationList from "../components/notifications/NotificationList";
import { noticeVersion, useNotifications } from "../hooks/useNotifications";
import type { AccountOutlet } from "../layout/CustomerAccountLayout";

export default function Notifications() {
  const { user } = useOutletContext<AccountOutlet>();
  const notifications = useNotifications("customer", user._id, noticeVersion(user.preferences));
  return <>
    <NotificationList notifications={notifications} />
    <p className="mt-4 text-ui-body text-app-text-light">Choose what you hear about in <Link to="/account/notifications" className="font-semibold text-app-green underline">notification settings</Link>.</p>
  </>;
}
