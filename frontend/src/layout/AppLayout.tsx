import { Suspense } from "react"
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

const AppLayout = () => {
  const { pathname } = useLocation();
  const storePath = pathname.toLowerCase().replace(/\/+$/, "");
  const checkout = storePath === "/checkout";
  // Sign-in and password reset pages stand alone, without the store's header and footer.
  const signIn = storePath === "/login" || storePath === "/forgot-password" || storePath === "/reset-password";
  const catalog = storePath === "/products" || storePath.startsWith("/category/");
  return (
    // Page height = banner + navbar + main + footer. On short pages main grows to fill the visible
    // viewport (dvh, not vh, so mobile URL bars don't add phantom scroll); long pages just scroll.
    // reducedMotion="user": visitors who ask their system for less motion get fades only, no movement.
    <MotionConfig reducedMotion="user">
    <div className={`flex min-h-dvh flex-col${checkout ? " checkout-shell" : catalog ? " catalog-store" : storePath === "/deals" ? " deals-store" : ""}`}>
     {!signIn && (checkout ? <CheckoutHeader/> : <><Banner/><Navbar/></>)}
      <main className="flex-1">
         {/* The header and footer stay while a page's code downloads the first time. */}
         <Suspense fallback={signIn ? <Loading fullScreen/> : <PageSkeleton/>}>
           <Outlet/>
         </Suspense>
      </main>
      {checkout && <CheckoutBenefits/>}
      {!signIn && <><Footer/><CartModal/><CartSignInDialog/></>}
    </div>
    </MotionConfig>
  )
}

export default AppLayout
