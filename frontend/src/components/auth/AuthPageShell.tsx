/**
 * AuthPageShell: the customer sign-in layout, a pale green panel with a drawing and a welcome on large screens, beside
 * the logo and the form on cream. Module: components/auth (feature: authentication); shared by the sign-in, forgot
 * password and reset password pages so they look like one place.
 * Props: panelTitle, panelText, picture, compactPicture, children (the form).
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import StoreIcon from "../brand/StoreIcon";
import { signInPicture, type Illustration } from "../../assets/illustrations";

interface Props {
  /** The panel beside the form on large screens: a heading (the highlighted words last) and a line of text. */
  panelTitle: ReactNode;
  panelText: string;
  /** The panel's drawing; the sign-in one unless told otherwise. */
  picture?: Illustration;
  /** Phones and tablets have no panel: show the drawing small, above the form. */
  compactPicture?: boolean;
  children: ReactNode;
}

export default function AuthPageShell({ panelTitle, panelText, picture = signInPicture, compactPicture = false, children }: Props) {
  // Decorative: the words beside it say the same. Lazy: the copy hidden at this screen size is never downloaded.
  // The key makes a new <img> when the drawing changes, so the old one doesn't linger while the new one loads.
  const drawing = (sizes: string, className: string) => (
    <img key={picture.src} {...picture} sizes={sizes} alt="" loading="lazy" decoding="async" className={className} />
  );
  return (
    <div className="min-h-dvh flex">
      <div className="hidden lg:flex lg:w-1/2 bg-green-50 items-center justify-center px-10 py-12">
        <div className="sticky top-12 w-full max-w-xl text-center">
          {drawing("(min-width: 1280px) 576px, 45vw", "mx-auto w-full h-auto max-h-[58dvh] object-contain")}
          <h2 className="text-ui-section text-app-green mt-8 mb-4 leading-tight">{panelTitle}</h2>
          <div className="w-20 h-1 bg-app-orange mx-auto mb-4 rounded-full"></div>
          <p className="text-app-text-light font-serif text-ui-body max-w-sm mx-auto leading-relaxed">{panelText}</p>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center px-4 py-8 sm:py-12 bg-app-cream">
        <div className="w-full max-w-md">
          <div className="text-center">
            <Link to="/" className={`inline-flex items-center gap-3 group ${compactPicture ? "mb-4 lg:mb-8" : "mb-8"}`}>
              <StoreIcon size={44} />
              <p className="text-ui-card text-black font-semibold tracking-tight">
                Green<span className="font-bold text-green-600">Farm</span>
              </p>
            </Link>
          </div>
          {compactPicture && drawing("(min-width: 640px) 240px, 170px", "lg:hidden mx-auto mb-4 h-40 sm:h-56 w-auto object-contain")}
          {children}
        </div>
      </div>
    </div>
  );
}
