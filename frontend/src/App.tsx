/**
 * Main route tree for the storefront, seller onboarding, the seller workspace (/seller/:slug, Phase 9), the platform
 * admin and the delivery workspace. Pages load lazily; route guards (CustomerRoute, AdminRoute) only decide what to
 * show, and the API authorizes every request.
 * GreenFarm Seller Center (Seller Center, Phase A): /sell, /sell/apply, /sell/sign-in and /seller use their own
 * layout (SellerCenterLayout) without the store navbar, search, categories or footer.
 * Phase B: /sell/apply is the guided application (pages/sellerCenter/SellerApply), and /sell/terms the seller terms.
 * Phase D: /sell/status (signed in) shows where the user's application stands.
 * Phase 10 step 5: /promotions/:slug is a running promotion campaign's page, and /admin/marketplace/promotions the
 * admin's campaign list and editor. Phase 10 step 6: /admin/marketplace/moderation-log is the platform moderation log.
 * Phase 14 (platform administration): /admin/vendors/:vendorId is one seller's page (profile, products, orders,
 * performance, activity), /admin/notifications the broadcasts page, /admin/audit-log the platform audit log and
 * /admin/administrators the super admin's administrator accounts.
 */
import Toaster from "./components/toast/Toaster";
import { Suspense, useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { LazyMotion } from "motion/react";
import { lazyPage, whenIdle } from "./utils/lazyPage";
import Loading from "./components/card/Loading";
import AppLayout from "./layout/AppLayout";
import Home from "./pages/Home";
import CustomerRoute from "./routes/CustomerRoute";
import AdminRoute from "./routes/AdminRoute";
import AdminEntry from "./routes/AdminEntry";
import NotFound from "./pages/NotFound";
import SeoManager from "./components/seo/SeoManager";
import FaviconManager from "./components/seo/FaviconManager";
import AppNotices from "./components/pwa/AppNotices";
import LaunchScreen from "./components/pwa/LaunchScreen";
import ScrollMemory from "./components/common/ScrollMemory";
import PageBoundary from "./components/common/PageBoundary";
import { settingsSections } from "./utils/customerAccountRoutes";

// Customer pages
const Login = lazyPage(() => import("./pages/Login"));
const ForgotPassword = lazyPage(() => import("./pages/ForgotPassword"));
const ResetPassword = lazyPage(() => import("./pages/ResetPassword"));
const ProductPage = lazyPage(() => import("./pages/ProductPage"));
const MyOrders = lazyPage(() => import("./pages/MyOrders"));
const SearchResults = lazyPage(() => import("./pages/SearchResults"));
const Checkout = lazyPage(() => import("./pages/Checkout"));
const Cart = lazyPage(() => import("./pages/Cart"));
const FlashDeals = lazyPage(() => import("./pages/FlashDeals"));
const Categories = lazyPage(() => import("./pages/Categories"));
const Wishlist = lazyPage(() => import("./pages/Wishlist"));
const Plans = lazyPage(() => import("./pages/promote/Plans"));
const BrandLanding = lazyPage(() => import("./pages/promoteBrand/BrandLanding"));
const PromoteBrand = lazyPage(() => import("./pages/promoteBrand/PromoteBrand"));
const BrandPay = lazyPage(() => import("./pages/promoteBrand/BrandPay"));
const BrandResults = lazyPage(() => import("./pages/promoteBrand/BrandResults"));
const Notifications = lazyPage(() => import("./pages/Notifications"));
const Promotion = lazyPage(() => import("./pages/Promotion"));
const OrderTracking = lazyPage(() => import("./pages/OrderTracking"));
const OrderReceipt = lazyPage(() => import("./pages/OrderReceipt"));
// Phase 11: one checkout with every seller's order in it.
const CheckoutOrder = lazyPage(() => import("./pages/CheckoutOrder"));
const Addresses = lazyPage(() => import("./pages/Addresses"));
const FollowedStores = lazyPage(() => import("./pages/FollowedStores"));
const RecentlyViewed = lazyPage(() => import("./pages/RecentlyViewed"));
const MyAccount = lazyPage(() => import("./pages/MyAccount"));
const CustomerAccountLayout = lazyPage(() => import("./layout/CustomerAccountLayout"));
const Products = lazyPage(() => import("./pages/Product"));
const MarketplaceVendors = lazyPage(() => import("./pages/MarketplaceVendors"));
const SellerCenterLayout = lazyPage(() => import("./layout/SellerCenterLayout"));
const SellerOnboardingLayout = lazyPage(() => import("./layout/SellerOnboardingLayout"));
const BrandRequestLayout = lazyPage(() => import("./layout/BrandRequestLayout"));
const DeliveryOnboardingLayout = lazyPage(() => import("./layout/DeliveryOnboardingLayout"));
const SellerWelcome = lazyPage(() => import("./pages/sellerCenter/SellerWelcome"));
const SellerSignIn = lazyPage(() => import("./pages/sellerCenter/SellerSignIn"));
const SellerApply = lazyPage(() => import("./pages/sellerCenter/SellerApply"));
const SellerTerms = lazyPage(() => import("./pages/sellerCenter/SellerTerms"));
const SellerStatus = lazyPage(() => import("./pages/sellerCenter/SellerStatus"));
const SellerDashboard = lazyPage(() => import("./pages/seller/SellerDashboard"));
// Seller workspace (Phase 9): its own shell, like the admin area, reusing the admin components
const SellerLayout = lazyPage(() => import("./pages/seller/SellerLayout"));
const SellerOverview = lazyPage(() => import("./pages/seller/SellerOverview"));
const SellerProducts = lazyPage(() => import("./pages/seller/SellerProducts"));
const SellerProductForm = lazyPage(() => import("./pages/seller/SellerProductForm"));
const SellerInventory = lazyPage(() => import("./pages/seller/SellerInventory"));
const SellerPreorders = lazyPage(() => import("./pages/seller/SellerPreorders"));
const SellerOrders = lazyPage(() => import("./pages/seller/SellerOrders"));
const SellerOrderDetail = lazyPage(() => import("./pages/seller/SellerOrderDetail"));
const SellerAnalytics = lazyPage(() => import("./pages/seller/SellerAnalytics"));
const SellerAgreements = lazyPage(() => import("./pages/seller/SellerAgreements"));
const SellerEarnings = lazyPage(() => import("./pages/seller/SellerEarnings"));
const SellerBusinessProfile = lazyPage(() => import("./pages/seller/SellerBusinessProfile"));
const SellerPromotions = lazyPage(() => import("./pages/seller/SellerPromotions"));
const SellerBoosts = lazyPage(() => import("./pages/seller/SellerBoosts"));
const SellerSettings = lazyPage(() => import("./pages/seller/SellerSettings"));
const SellerNotifications = lazyPage(() => import("./pages/seller/SellerNotifications"));

// Admin area
const AdminLayout = lazyPage(() => import("./pages/admin/AdminLayout"));
const AdminDashboard = lazyPage(() => import("./pages/admin/AdminDashboard"));
const AdminProducts = lazyPage(() => import("./pages/admin/AdminProducts"));
const AdminProductForm = lazyPage(() => import("./pages/admin/AdminProductForm"));
const AdminOrders = lazyPage(() => import("./pages/admin/AdminOrders"));
const AdminDeliveryPartners = lazyPage(() => import("./pages/admin/AdminDeliveryPartners"));
const AdminRiderCash = lazyPage(() => import("./pages/admin/AdminRiderCash"));
const FinanceOverview = lazyPage(() => import("./pages/admin/finance/FinanceOverview"));
const CommissionManagement = lazyPage(() => import("./pages/admin/finance/commission/CommissionManagement"));
const FinanceSellers = lazyPage(() => import("./pages/admin/finance/FinanceSellers"));
const FinanceSeller = lazyPage(() => import("./pages/admin/finance/FinanceSeller"));
const FinanceRefunds = lazyPage(() => import("./pages/admin/finance/FinanceRefunds"));
const FinanceBrandPayments = lazyPage(() => import("./pages/admin/finance/FinanceBrandPayments"));
const FinanceSettings = lazyPage(() => import("./pages/admin/finance/FinanceSettings"));
const AdminDeliveryRates = lazyPage(() => import("./pages/admin/AdminDeliveryRates"));
const AdminDeliveryApplications = lazyPage(() => import("./pages/admin/AdminDeliveryApplications"));
const AdminDeliveryAssignments = lazyPage(() => import("./pages/admin/AdminDeliveryAssignments"));
const AdminCategories = lazyPage(() => import("./pages/admin/AdminCategories"));
const AdminSellingUnits = lazyPage(() => import("./pages/admin/AdminSellingUnits"));
const AdminProductTypes = lazyPage(() => import("./pages/admin/AdminProductTypes"));
const AdminCustomers = lazyPage(() => import("./pages/admin/AdminCustomers"));
const AdminInventory = lazyPage(() => import("./pages/admin/AdminInventory"));
const AdminLowStock = lazyPage(() => import("./pages/admin/AdminLowStock"));
const AdminPreorders = lazyPage(() => import("./pages/admin/AdminPreorders"));
const AdminDeals = lazyPage(() => import("./pages/admin/AdminDeals"));
const AdminRevenue = lazyPage(() => import("./pages/admin/AdminRevenue"));
const AdminReports = lazyPage(() => import("./pages/admin/AdminReports"));
const AdminSettings = lazyPage(() => import("./pages/admin/AdminSettings"));
const AdminVendors = lazyPage(() => import("./pages/admin/AdminVendors"));
const AdminSellerApplications = lazyPage(() => import("./pages/admin/AdminSellerApplications"));
const AdminSellerApplicationDetail = lazyPage(() => import("./pages/admin/AdminSellerApplicationDetail"));
const AdminMarketplaceProducts = lazyPage(() => import("./pages/admin/AdminMarketplaceProducts"));
const AdminFeatured = lazyPage(() => import("./pages/admin/AdminFeatured"));
const AdminPromotions = lazyPage(() => import("./pages/admin/AdminPromotions"));
const AdminBoosts = lazyPage(() => import("./pages/admin/AdminBoosts"));
const AdminBrands = lazyPage(() => import("./pages/admin/brands/AdminBrands"));
const AdminModerationLog = lazyPage(() => import("./pages/admin/AdminModerationLog"));
const AdminVendorDetail = lazyPage(() => import("./pages/admin/AdminVendorDetail"));
const AdminNotifications = lazyPage(() => import("./pages/admin/AdminNotifications"));
const AdminAuditLog = lazyPage(() => import("./pages/admin/AdminAuditLog"));
const AdminAdministrators = lazyPage(() => import("./pages/admin/AdminAdministrators"));

// Delivery partner area
const DeliveryApply = lazyPage(() => import("./pages/delivery/DeliveryApply"));
const DeliveryStatus = lazyPage(() => import("./pages/delivery/DeliveryStatus"));
const DeliveryLogin = lazyPage(() => import("./pages/delivery/DeliveryLogin"));
const DeliveryLayout = lazyPage(() => import("./pages/delivery/DeliveryLayout"));
const DeliveryDashboard = lazyPage(() => import("./pages/delivery/DeliveryDashboard"));
const DeliveryEarnings = lazyPage(() => import("./pages/delivery/DeliveryEarnings"));
const DeliveryHistory = lazyPage(() => import("./pages/delivery/DeliveryHistory"));
const DeliveryList = lazyPage(() => import("./pages/delivery/DeliveryList"));
const DeliveryDetail = lazyPage(() => import("./pages/delivery/DeliveryDetail"));
const DeliveryProfile = lazyPage(() => import("./pages/delivery/DeliveryProfile"));

// Only the store layout and the home page are in the first download; every other page's code (and the admin and
// delivery partner areas, with their charts, editors and map library) loads when it's first visited.
// Pages shoppers usually open next are fetched while the browser is idle, so moving on from the home page stays instant.
const likelyNext = [Products, Categories, ProductPage, Cart, FlashDeals, SearchResults, Login];

// Animated elements (<m.*>) use only a small renderer; the animation engine downloads separately, straight after
// the app starts. If that download fails, elements waiting to fade in are shown as they are (index.css), so a
// page is never left blank.
const loadMotion = () => import("./components/common/motionFeatures")
  .then((module) => module.default)
  .catch((error: unknown) => {
    console.warn("Animations are unavailable for this visit.", error);
    document.documentElement.dataset.motion = "unavailable";
    // Never settles: LazyMotion has no failure path, and the page carries on without animations.
    return new Promise<never>(() => {});
  });

const App = () => {
  const { pathname } = useLocation();
  const storefront = !pathname.startsWith("/admin") && !pathname.startsWith("/delivery");
  useEffect(() => {
    // One page per quiet moment, so parsing them never lands in the middle of a scroll.
    if (storefront) likelyNext.forEach((page) => whenIdle(() => void page.preload().catch(() => {})));
  }, [storefront]);
  return (
    // Around every area, not just the store: admin settings preview the store's animated adverts and banners.
    // strict: a full `motion.*` element (which would bring the whole engine back into the first download) is an error.
    <LazyMotion features={loadMotion} strict>
      {/* GreenFarm toasts for the whole app: customer, admin and delivery partner pages */}
      <Toaster />
      {/* Title, description, canonical, sharing tags and structured data for the current address */}
      <SeoManager />
      {/* The favicon saved in Admin → Settings, on every page */}
      <FaviconManager />
      {/* The installed app's launch screen leaves once the first page is showing */}
      <LaunchScreen />
      {/* Installed-app notices: connection lost, new version, install offer */}
      <AppNotices />
      {/* New pages open at the top; pages visited before open where they were left */}
      <ScrollMemory />

      {/* Pages outside the store layout (admin and partner areas) while their code loads. */}
      <PageBoundary at={pathname} fullScreen>
      <Suspense fallback={<Loading fullScreen />}>
      <Routes>
        {/* Main Pages */}
        <Route path="/" element={<AppLayout />}>
          <Route index element={<Home />} />
          <Route path="login" element={<Login />} />
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="reset-password" element={<ResetPassword />} />
          <Route path="products" element={<Products />} />
          <Route path="categories" element={<Categories />} />
          <Route path="category/:slug" element={<Products />} />
          <Route path="products/:id" element={<ProductPage />} />
          <Route path="vendors" element={<MarketplaceVendors />} />
          <Route path="vendors/:vendorSlug" element={<MarketplaceVendors />} />
          <Route path="search" element={<SearchResults />} />
          <Route path="deals" element={<FlashDeals />} />
          <Route path="promotions/:slug" element={<Promotion />} />
          <Route path="cart" element={<Cart />} />
          <Route path="wishlist" element={<Wishlist />} />
          <Route element={<CustomerRoute />}>
            {/* The whole cart, or one seller's lines ("Buy now"). */}
            <Route path="checkout" element={<Checkout />} />
            <Route path="checkout/:vendorSlug" element={<Checkout />} />
            <Route element={<CustomerAccountLayout />}>
              <Route path="account" element={<MyAccount />} />
              {settingsSections.map((section) => <Route key={section.key} path={`account/${section.key}`} element={<MyAccount section={section} />} />)}
              <Route path="my-orders" element={<MyOrders />} />
              <Route path="my-orders/checkout/:id" element={<CheckoutOrder />} />
              <Route path="my-orders/:id" element={<OrderTracking />} />
              <Route path="my-orders/:id/receipt" element={<OrderReceipt />} />
              <Route path="my-address" element={<Addresses />} />
              <Route path="following" element={<FollowedStores />} />
              <Route path="recently-viewed" element={<RecentlyViewed />} />
              <Route path="notifications" element={<Notifications />} />
            </Route>
          </Route>
        </Route>

        {/* Anything else: a not-found page that fills the screen, without the store's header and footer (the server marks
            it 404 and noindex), never a redirect home.
            On Vercel the status comes from the page list in vercel.json: add new pages there too (tests/not-found.test.ts). */}
        <Route path="*" element={<NotFound />} />

        {/* The admin sign-in has a secret address (ADMIN_LOGIN_PATH) that only the server knows: every one-segment
            address that isn't a store page asks it (store pages above win over this pattern), and shows the sign-in
            form or the store's not-found page. /admin/login is no longer special. */}
        <Route path="/:entry" element={<AdminEntry />} />

        {/* GreenFarm Seller Center: its own layout, no store navbar, search, categories or footer. Prospective sellers
            read about selling, sign in with their normal GreenFarm account and apply; /seller lists the user's
            businesses and application status. Static paths, so they win over the one-segment admin entry above. */}
        <Route element={<SellerCenterLayout />}>
          <Route path="/sell" element={<SellerWelcome />} />
          <Route path="/sell/terms" element={<SellerTerms />} />
          <Route path="/sell/sign-in" element={<SellerSignIn />} />
          <Route element={<CustomerRoute signInPath="/sell/sign-in" signedOutPath="/sell" />}>
            <Route path="/seller" element={<SellerDashboard />} />
            <Route path="/sell/status" element={<SellerStatus />} />
          </Route>
        </Route>
        {/* The application itself: a focused onboarding layout (logo, help, exit) with no store or Seller Center
            navigation, so nothing pulls the applicant away mid-way. The page handles signed-out visitors itself. */}
        <Route element={<SellerOnboardingLayout />}>
          <Route path="/sell/apply" element={<SellerApply />} />
        </Route>

        {/* Seller workspace: a signed-in customer account that the server confirms is a member of the business.
            SellerLayout also gates each page by the member's permissions; the API enforces them again.
            A signed-out visitor is sent to the Seller Center sign-in, which brings them back to this page afterwards. */}
        <Route element={<CustomerRoute signInPath="/sell/sign-in" />}>
          <Route path="/seller/:slug" element={<SellerLayout />}>
            <Route index element={<Navigate to="overview" replace />} />
            <Route path="overview" element={<SellerOverview />} />
            <Route path="products" element={<SellerProducts />} />
            <Route path="products/new" element={<SellerProductForm />} />
            <Route path="products/:id" element={<SellerProductForm />} />
            <Route path="inventory" element={<SellerInventory />} />
            <Route path="orders" element={<SellerOrders />} />
            <Route path="orders/:orderId" element={<SellerOrderDetail />} />
            <Route path="preorders" element={<SellerPreorders />} />
            <Route path="analytics" element={<SellerAnalytics />} />
            <Route path="earnings" element={<SellerEarnings />} />
            <Route path="agreements" element={<SellerAgreements />} />
            <Route path="notifications" element={<SellerNotifications />} />
            <Route path="promotions" element={<SellerPromotions />} />
            <Route path="boosts" element={<SellerBoosts />} />
            <Route path="profile" element={<SellerBusinessProfile />} />
            <Route path="settings" element={<SellerSettings />} />
            <Route path="*" element={<Navigate to="overview" replace />} />
          </Route>
        </Route>

        {/* Admin Pages */}
        <Route element={<AdminRoute />}>
          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<Navigate to="dashboard" replace />} />
            <Route path="dashboard" element={<AdminDashboard />} />
            <Route path="products" element={<AdminProducts />} />
            <Route path="products/new" element={<AdminProductForm />} />
            <Route path="products/:id/edit" element={<AdminProductForm />} />
            <Route path="marketplace/products" element={<AdminMarketplaceProducts />} />
            <Route path="marketplace/featured" element={<AdminFeatured />} />
            <Route path="marketplace/promotions" element={<AdminPromotions />} />
            <Route path="marketplace/boosts" element={<AdminBoosts />} />
            <Route path="marketplace/brands" element={<AdminBrands />} />
            <Route path="marketplace/moderation-log" element={<AdminModerationLog />} />
            <Route path="orders" element={<AdminOrders />} />
            <Route path="preorders" element={<AdminPreorders />} />
            <Route path="categories" element={<AdminCategories />} />
            <Route path="selling-units" element={<AdminSellingUnits />} />
            <Route path="product-types" element={<AdminProductTypes />} />
            <Route path="customers" element={<AdminCustomers />} />
            <Route path="vendors" element={<AdminVendors />} />
            <Route path="vendors/:vendorId" element={<AdminVendorDetail />} />
            <Route path="notifications" element={<AdminNotifications />} />
            <Route path="audit-log" element={<AdminAuditLog />} />
            <Route path="administrators" element={<AdminAdministrators />} />
            <Route path="seller-applications" element={<AdminSellerApplications />} />
            <Route path="seller-applications/:id" element={<AdminSellerApplicationDetail />} />
            <Route path="delivery/applications" element={<AdminDeliveryApplications />} />
            <Route path="delivery/partners" element={<AdminDeliveryPartners />} />
            <Route path="delivery/rates" element={<AdminDeliveryRates />} />
            <Route path="delivery/cash" element={<AdminRiderCash />} />
            <Route path="finance" element={<FinanceOverview />} />
            <Route path="finance/percentages" element={<CommissionManagement />} />
            <Route path="finance/sellers" element={<FinanceSellers />} />
            <Route path="finance/sellers/:vendorId" element={<FinanceSeller />} />
            <Route path="finance/refunds" element={<FinanceRefunds />} />
            <Route path="finance/brand-payments" element={<FinanceBrandPayments />} />
            <Route path="finance/settings" element={<FinanceSettings />} />
            <Route path="delivery/assignments" element={<AdminDeliveryAssignments />} />
            <Route path="delivery-partners" element={<Navigate to="/admin/delivery/partners" replace />} />
            <Route path="inventory" element={<AdminInventory />} />
            <Route path="inventory/low-stock" element={<AdminLowStock />} />
            <Route path="deals" element={<AdminDeals />} />
            <Route path="banners" element={<Navigate to="/admin/settings?section=banners" replace />} />
            <Route path="revenue" element={<AdminRevenue />} />
            <Route path="reports" element={<AdminReports />} />
            <Route path="storefront" element={<AdminSettings />} />
            <Route path="settings" element={<AdminSettings />} />
          </Route>
        </Route>

        {/* Applying to deliver: outside the customer store, in its own layout with only the form to fill in (no store
            header, categories, footer or bottom bar). Public; static paths, so they win over the partner area below. */}
        <Route element={<DeliveryOnboardingLayout />}>
          <Route path="/delivery-partner/apply" element={<DeliveryApply />} />
          <Route path="/delivery-partner/status" element={<DeliveryStatus />} />
        </Route>

        {/* Businesses that don't sell here ask to advertise: also outside the store. First the page that shows how it looks, then the form. */}
        <Route element={<BrandRequestLayout />}>
          <Route path="/promote-your-brand" element={<BrandLanding />} />
          <Route path="/promote-your-brand/start" element={<PromoteBrand />} />
          <Route path="/promote-your-brand/pay" element={<BrandPay />} />
          <Route path="/promote-your-brand/results" element={<BrandResults />} />
        </Route>

        {/* Every advertising plan, for sellers and for brands: outside the store, with its own small header. */}
        <Route path="/promote" element={<Plans />} />

        {/* Delivery partners: their own accounts and sign-in, separate from customers. The layout checks the partner session. */}
        <Route path="/delivery-partner/login" element={<DeliveryLogin />} />
        <Route path="/delivery-partner/forgot-password" element={<ForgotPassword account="partner" />} />
        <Route path="/delivery-partner/reset-password" element={<ResetPassword account="partner" />} />
        <Route path="/delivery-partner" element={<DeliveryLayout />}>
          <Route index element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<DeliveryDashboard />} />
          <Route path="deliveries" element={<DeliveryList />} />
          <Route path="deliveries/:id" element={<DeliveryDetail />} />
          <Route path="history" element={<DeliveryHistory />} />
          <Route path="earnings" element={<DeliveryEarnings />} />
          <Route path="profile" element={<DeliveryProfile />} />
        </Route>
        <Route path="/delivery/*" element={<Navigate to="/delivery-partner/login" replace />} />
      </Routes>
      </Suspense>
      </PageBoundary>
    </LazyMotion>
  );
};

export default App;
