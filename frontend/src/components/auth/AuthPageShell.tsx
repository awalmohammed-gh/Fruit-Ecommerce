/**
 * AuthPageShell: the customer sign-in layout, a green welcome panel on large screens beside the logo and the form on
 * cream. Module: components/auth (feature: authentication); shared by the sign-in, forgot password and reset password
 * pages so they look like one place. Props: panelTitle, panelText, children (the form).
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import StoreIcon from "../brand/StoreIcon";
import { heroSectionData } from "../../assets/assets";

interface Props {
  /** The green panel beside the form on large screens: a heading (the highlighted words last) and a line of text. */
  panelTitle: ReactNode;
  panelText: string;
  children: ReactNode;
}

// The customer sign-in layout: a green welcome panel on large screens, the logo and the form on cream.
// Shared by the sign-in, forgot password and reset password pages so they look like one place.
export default function AuthPageShell({ panelTitle, panelText, children }: Props) {
  return (
    <div className="min-h-dvh flex">
      <div className="hidden lg:flex lg:w-1/2 bg-app-green relative items-center justify-center overflow-hidden">
        <img
          className="absolute inset-0 w-full h-full object-cover opacity-10"
          src={heroSectionData.hero_image}
          alt=""
          // Lazy: the panel is hidden on phones and tablets, where the picture is then never downloaded.
          loading="lazy"
          decoding="async"
        />
        <div className="relative text-center px-12 z-10">
          <h2 className="text-ui-section text-white mb-6 leading-tight">{panelTitle}</h2>
          <div className="w-20 h-1 bg-green-400 mx-auto mb-6 rounded-full"></div>
          <p className="text-white/80 font-serif text-ui-body max-w-sm mx-auto leading-relaxed">{panelText}</p>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center px-4 py-12 bg-app-cream">
        <div className="w-full max-w-md">
          <div className="text-center">
            <Link to="/" className="inline-flex items-center gap-3 mb-8 group">
              <StoreIcon size={44} />
              <p className="text-ui-card text-black font-semibold tracking-tight">
                Green<span className="font-bold text-green-600">Farm</span>
              </p>
            </Link>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
