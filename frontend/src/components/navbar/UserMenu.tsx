/**
 * The shopper's account menu in the storefront header (desktop and phone). Module: components/navbar.
 *
 * Props: user (null when signed out), variant ("desktop" or "phone"), selling (the selling link from useSellerLink:
 * "Become a Seller", "Seller Application" or "Seller Dashboard", shared with the header button), onOpen (called each
 * time the menu opens; the navbar checks the user's seller status again then).
 * State: open, loggingOut. Hooks: useCustomerAuth (sign out), useClickOutside, useNavigate.
 *
 * Security: display only. The server lists only the signed-in user's own memberships, and the seller workspace
 * checks membership again on every request.
 */
import {
  BellIcon,
  ChevronDownIcon,
  HeartIcon,
  LifeBuoyIcon,
  LogOutIcon,
  LogInIcon,
  MapPinIcon,
  Package2Icon,
  UserIcon,
  UserPlusIcon,
} from "lucide-react";
import { useCallback, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useCustomerAuth, type AuthUser } from "../../context/CustomerAuthContext";
import { useClickOutside } from "../../hooks/useClickOutside";
import { dropdownPanel } from "./navConfig";
import UserAvatar from "./UserAvatar";
import toast, { errorMessage } from "../toast/toast";
import type { SellerLink } from "./useSellerLink";

const accountLinks = [
  { name: "My Account", path: "/account", icon: UserIcon },
  { name: "My Orders", path: "/my-orders", icon: Package2Icon },
  { name: "Saved Addresses", path: "/my-address", icon: MapPinIcon },
  { name: "Stores You Follow", path: "/following", icon: HeartIcon },
  { name: "Notifications", path: "/account/notifications", icon: BellIcon },
];

/**
 * The account menu. "desktop" (default): avatar and chevron in the header. "phone": the header's 44px avatar
 * button on phones, opening the same menu, sized to fit the screen.
 */
const UserMenu = ({ user, variant = "desktop", selling, onOpen }: {
  user: AuthUser | null; variant?: "desktop" | "phone"; selling: SellerLink; onOpen?: () => void;
}) => {
  const phone = variant === "phone";
  // Both variants are in the page (one hidden by CSS), so each needs its own ID.
  const menuId = useId();
  const { logout } = useCustomerAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const toggle = () => {
    // Each open checks the seller status again, so an application sent or approved since shows up.
    if (!open) onOpen?.();
    setOpen((prev) => !prev);
  };
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(ref, close, open);

  const handleLogout = async () => {
    setLoggingOut(true);
    try { await logout(); close(); navigate("/"); }
    catch (error) { toast.error(errorMessage(error, "Unable to sign out")); }
    finally { setLoggingOut(false); }
  };

  return (
    <div ref={ref} className={phone ? "relative nav-mobile-account" : "relative"}>
      <button
        type="button"
        onClick={toggle}
        aria-controls={menuId}
        aria-expanded={open}
        aria-label="Account menu"
        className={phone ? "nav-icon-btn nav-account-toggle" : "flex items-center gap-1.5 h-10 pl-1 pr-2 rounded-full hover:bg-[#f1ece2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-orange"}
      >
        {user ? <UserAvatar name={user.fullName} avatar={user.avatar} className={phone ? "size-8 text-ui-caption" : "size-8 text-ui-card"} /> : <UserIcon className="size-5 text-zinc-900" aria-hidden="true" />}
        {!phone && <ChevronDownIcon
          className={`size-3 text-zinc-500 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />}
      </button>

      <div
        id={menuId}
        aria-label="Account options"
        inert={!open}
        className={`absolute right-0 top-full mt-2.5 w-64 ${phone ? "max-w-[calc(100vw-24px)] max-h-[calc(100dvh-96px)] overflow-y-auto overscroll-contain" : ""} bg-white rounded-xl shadow-lg border border-app-border py-2 z-50 origin-top-right ${dropdownPanel(open)}`}
      >
        {user ? <>
        <div className="flex items-center gap-3 px-4 pt-1 pb-3 border-b border-app-border">
          <UserAvatar name={user.fullName} avatar={user.avatar} className="size-9 text-ui-card" />
          <div className="min-w-0">
            <p className="text-ui-body font-semibold text-zinc-900 truncate">{user.fullName}</p>
            <p className="text-ui-caption text-zinc-500 truncate">{user.email}</p>
          </div>
        </div>

        <div className="py-1">
          {accountLinks.map(({ name, path, icon: Icon }) => (
            <Link key={name} to={path} onClick={close} className="dropdown-link">
              <Icon size={16} />
              {name}
            </Link>
          ))}
        </div>

        <div className="border-t border-app-border py-1">
          <Link to={selling.path} onClick={close} className="dropdown-link">
            <selling.icon size={16} />
            {selling.name}
          </Link>
        </div>

        <div className="border-t border-app-border py-1">
          <Link to="/account/help" onClick={close} className="dropdown-link">
            <LifeBuoyIcon size={16} />
            Help & Support
          </Link>
        </div>

        <div className="border-t border-app-border pt-1">
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            className="flex items-center gap-3 px-4 py-2.5 text-ui-nav font-medium text-zinc-500 hover:text-app-error hover:bg-red-50 w-full transition-colors"
          >
            <LogOutIcon size={16} />
            {loggingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
        </> : <>
          <Link to="/login" onClick={close} className="dropdown-link">
            <LogInIcon size={16} />
            Sign in
          </Link>
          <Link to="/login?mode=signup" onClick={close} className="dropdown-link">
            <UserPlusIcon size={16} />
            Create account
          </Link>
        </>}
      </div>
    </div>
  );
};

export default UserMenu;
