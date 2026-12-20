/**
 * Small pieces of storefront content and lookups kept in code: the hero picture and text, the delivery partner sign-in
 * image, the app promotion text and the order status colours. Module: shared assets.
 * The old footerData (template placeholders, used only by the Help page) was removed; store contact details come from
 * Admin → Settings through useStoreContact (hooks/useSiteContent.ts).
 */
// WebP copy of hero_image.jpg (60 KB instead of 103 KB); the original stays beside it.
import hero_bg from "./optimized/hero_image-736.webp";

export const assets = {
    hero_bg,
};

export const heroSectionData = {
    description: "Fresh, organic groceries delivered from local farms to your doorstep. Quality you can taste, convenience you deserve.",
    hero_image: hero_bg,
};

export const deliveryPartnerLoginImage = "https://images.unsplash.com/photo-1610832958506-aa56368176cf?w=200";

export const appPromoBannerData = {
  title: "Fresh Produce Delivered Fast",
  description:
    "Download the Green Farm app to shop farm-fresh groceries, track your orders in real time, and enjoy exclusive member discounts.",
};

export const statusColors: Record<string, string> = {
    "Pre-ordered": "bg-amber-100 text-amber-800",
    "Order Placed": "bg-blue-100 text-blue-700",
    Confirmed: "bg-indigo-100 text-indigo-700",
    Assigned: "bg-indigo-100 text-indigo-700",
    Packed: "bg-purple-100 text-purple-700",
    "Out for Delivery": "bg-app-orange/10 text-app-orange",
    Delivered: "bg-green-100 text-green-700",
    Cancelled: "bg-red-100 text-red-700",
};

export const iconsForLeafpad = {
    truck: "https://cdn-icons-png.flaticon.com/512/3097/3097180.png",
    destination: "https://cdn-icons-png.flaticon.com/512/684/684908.png",
};
