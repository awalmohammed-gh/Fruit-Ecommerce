import { createRoot } from 'react-dom/client'
// Fonts ship with the app (hashed, cached for a year) instead of a render-blocking Google Fonts @import.
// Each subset (Latin, Latin Extended) is downloaded only when a page uses its characters (unicode-range).
// Poppins is the one typeface for the whole system: storefront, admin and the delivery workspace.
import '@fontsource/poppins/400.css'
import '@fontsource/poppins/500.css'
import '@fontsource/poppins/600.css'
import '@fontsource/poppins/700.css'
import '@fontsource/poppins/600-italic.css'
import './index.css'
import './phoneApp.css'
import App from './App.tsx'
import { BrowserRouter } from 'react-router-dom'
import { CartProvider } from './context/CartContext.tsx';
import { WishlistProvider } from './context/WishlistContext.tsx';
import { CustomerAuthProvider } from './context/CustomerAuthContext.tsx';
import { AdminAuthProvider } from './context/AdminAuthContext.tsx';
import { PartnerAuthProvider } from './context/PartnerAuthContext.tsx';
import { AddressProvider } from './context/AddressContext.tsx';
import { clearObsoleteBrowserStorage } from './utils/browserStorage.ts';
import { watchInstallOffer } from './pwa/install.ts';
import { startServiceWorker } from './pwa/serviceWorker.ts';

clearObsoleteBrowserStorage();
// Installable app: listen for the browser's install offer from the start, and register the service worker
// (production builds only; a browser without support, or a failed registration, just keeps the normal website).
watchInstallOffer();
startServiceWorker();

createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    {/* Three independent sign-ins, each in its own HTTP-only cookie; each restores only its own account. */}
    <CustomerAuthProvider>
    <AdminAuthProvider>
    <PartnerAuthProvider>
      <AddressProvider>
      <CartProvider>
        <WishlistProvider><App /></WishlistProvider>
      </CartProvider>
      </AddressProvider>
    </PartnerAuthProvider>
    </AdminAuthProvider>
    </CustomerAuthProvider>
  </BrowserRouter>,
);
