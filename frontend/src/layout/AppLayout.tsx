/**
 * AppLayout: the store's page frame: announcement bar, header, the page (or a loading skeleton while it downloads),
 * footer, the cart drawer, the cart sign-in dialog and, on phones, the bottom tab bar. Checkout gets its own slim header
 * and benefits strip instead. Module: layout; the parent route of every storefront page in App.tsx.
 * Props: children (a page shown without a route of its own, e.g. StoreNotFound).
 */
import { Suspense, type ReactNode } from "react"
import { Outlet, useLocation } from "react-router-dom"
import { MotionConfig } from "motion/react"
import Banner from "../components/common/Banner"
import Navbar from "./Navbar"
import Footer from "./Footer"
import CartModal from "../components/common/CartModal"
import CartSignInDialog from "../components/auth/CartSignInDialog"
import PageSkeleton from "../components/card/PageSkeleton"
import Loading from "../components/card/Loading"
import { CheckoutHeader, CheckoutBenefits } from "../components/Checkout/CheckoutChrome"
import { useCustomerAuth } from "../context/CustomerAuthContext"
import { useSellerLink } from "../components/navbar/useSellerLink"
import MobileBottomNav from "../components/navbar/MobileBottomNav"
import { navCatalogPaths, storefrontLayout } from "../components/navbar/navConfig"
import { useCatalogPrefetch } from "../hooks/useCatalogPrefetch"
import { useMobileKeyboard } from "../hooks/useMobileKeyboard"

// `children`: a page shown inside the store layout without a route of its own (StoreNotFound); otherwise the route's page.
const AppLayout = ({ children }: { children?: ReactNode }) => {
  const { pathname } = useLocation();
  const { path: storePath, auth: signIn, checkout, mobileNavigation } = storefrontLayout(pathname);
  const keyboardOpen = useMobileKeyboard(mobileNavigation);
  const catalog = storePath === "/products" || storePath.startsWith("/category/");
  // The navbar's category lists load in a quiet moment, and any category link as it is about to be clicked. Not on
  // sign-in and checkout pages, which have no navbar.
  // One check of the shopper's seller status, for the header and the phone's Account tab.
  const { user } = useCustomerAuth();
  const selling = useSellerLink(signIn || checkout ? null : user);
  useCatalogPrefetch(signIn || checkout ? [] : navCatalogPaths);
  return (
    // Page height = banner + navbar + main + footer. On short pages main grows to fill the visible
    // viewport (dvh, not vh, so mobile URL bars don't add phantom scroll); long pages just scroll.
    // reducedMotion="user": visitors who ask their system for less motion get fades only, no movement.
    <MotionConfig reducedMotion="user">
    <div className={`store-shell flex min-h-dvh flex-col${checkout ? " checkout-shell" : catalog ? " catalog-store" : storePath === "/deals" ? " deals-store" : ""}`}
      data-mobile-navigation={mobileNavigation || undefined} data-mobile-keyboard={keyboardOpen || undefined}>
     {!signIn && (checkout ? <CheckoutHeader/> : <><Banner/><Navbar mobileNavigation={mobileNavigation} selling={selling}/></>)}
      <main className="flex-1">
         {/* The header and footer stay while a page's code downloads the first time. */}
         <Suspense fallback={signIn ? <Loading fullScreen/> : <PageSkeleton/>}>
           {children ?? <Outlet/>}
         </Suspense>
      </main>
      {checkout && <CheckoutBenefits/>}
      {!signIn && <><Footer/><CartModal/><CartSignInDialog/></>}
      {mobileNavigation && <MobileBottomNav path={storePath} selling={selling} />}
    </div>
    </MotionConfig>
  )
}

export default AppLayout
