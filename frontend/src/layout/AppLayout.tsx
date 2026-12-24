/**
 * AppLayout: the store's page frame: announcement bar, header, the page (or a loading skeleton while it downloads),
 * footer, the cart drawer, the cart sign-in dialog and, on phones, the bottom tab bar. The first link, seen only with the keyboard, skips the header. A page that can't be opened
 * shows a message between the header and the footer (PageBoundary).
 * Module: layout; the parent route of every storefront page in App.tsx.
 */
import { Suspense } from "react"
import { Outlet, useLocation } from "react-router-dom"
import { MotionConfig } from "motion/react"
import Banner from "../components/common/Banner"
import Navbar from "./Navbar"
import Footer from "./Footer"
import CartModal from "../components/common/CartModal"
import CartSignInDialog from "../components/auth/CartSignInDialog"
import PageSkeleton from "../components/card/PageSkeleton"
import PageBoundary from "../components/common/PageBoundary"
import Loading from "../components/card/Loading"
import { useCustomerAuth } from "../context/CustomerAuthContext"
import { useSellerLink } from "../components/navbar/useSellerLink"
import MobileBottomNav from "../components/navbar/MobileBottomNav"
import { navCatalogPaths, storefrontLayout } from "../components/navbar/navConfig"
import { useCatalogPrefetch } from "../hooks/useCatalogPrefetch"
import { useMobileKeyboard } from "../hooks/useMobileKeyboard"

const AppLayout = () => {
  const { pathname } = useLocation();
  const { path: storePath, auth: signIn, mobileNavigation } = storefrontLayout(pathname);
  const keyboardOpen = useMobileKeyboard(mobileNavigation);
  const catalog = storePath === "/products" || storePath.startsWith("/category/");
  // The navbar's category lists load in a quiet moment, and any category link as it is about to be clicked. Not on
  // sign-in pages, which have no navbar.
  // One check of the shopper's seller status, for the header and the phone's Account page (which gets it through the Outlets).
  const { user } = useCustomerAuth();
  const selling = useSellerLink(signIn ? null : user);
  useCatalogPrefetch(signIn ? [] : navCatalogPaths);
  return (
    // Page height = banner + navbar + main + footer. On short pages main grows to fill the visible
    // viewport (dvh, not vh, so mobile URL bars don't add phantom scroll); long pages just scroll.
    // reducedMotion="user": visitors who ask their system for less motion get fades only, no movement.
    <MotionConfig reducedMotion="user">
    <div className={`store-shell flex min-h-dvh flex-col${catalog ? " catalog-store" : storePath === "/deals" ? " deals-store" : ""}`}
      data-mobile-navigation={mobileNavigation || undefined} data-mobile-keyboard={keyboardOpen || undefined}>
     {!signIn && <a href="#store-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-60 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:font-semibold focus:text-app-green focus:shadow-lg">Skip to content</a>}
     {!signIn && <><Banner/><Navbar mobileNavigation={mobileNavigation} selling={selling}/></>}
      <main id="store-main" className="flex-1 scroll-mt-32">
         {/* The header and footer stay while a page's code downloads the first time. */}
         <PageBoundary at={pathname}>
         <Suspense fallback={signIn ? <Loading fullScreen/> : <PageSkeleton/>}>
           <Outlet context={selling}/>
         </Suspense>
         </PageBoundary>
      </main>
      {!signIn && <><Footer/><CartModal/><CartSignInDialog/></>}
      {mobileNavigation && <MobileBottomNav path={storePath} />}
    </div>
    </MotionConfig>
  )
}

export default AppLayout
