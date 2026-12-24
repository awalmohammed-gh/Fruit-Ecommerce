/**
 * SeoManager: keeps the page title, description, canonical link, robots rule, sharing tags and structured data in step
 * with the current address. Module: components/seo; rendered once in App. Renders nothing.
 * API: GET /api/seo?path= (seoApi.page). The server decides the tags from the database, so they follow what the admin
 * last saved; when the server sent the page itself the same tags are already in the HTML and are replaced here.
 */
import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { seoApi, type PageMeta } from "../../frontApisRoute/seo";
import { useSiteContent } from "../../hooks/useSiteContent";
import { settingsSections } from "../../utils/customerAccountRoutes";

const privatePages: [RegExp, string][] = [
  [/^\/login$/, "Sign in"], [/^\/forgot-password$/, "Forgot password"], [/^\/reset-password$/, "Reset password"], [/^\/cart$/, "Your cart"], [/^\/checkout$/, "Checkout"],
  [/^\/account$/, "My account"], [/^\/my-orders(?:\/.*)?$/, "My orders"], [/^\/my-address$/, "Saved addresses"], [/^\/following$/, "Stores you follow"], [/^\/recently-viewed$/, "Recently viewed"], [/^\/wishlist$/, "Your wishlist"], [/^\/notifications$/, "Notifications"],
  ...settingsSections.map(({ key, label }): [RegExp, string] => [new RegExp(`^/account/${key}$`), label]),
  [/^\/admin(?:\/.*)?$/, "GreenFarm Management"], [/^\/delivery(?:-partner)?(?:\/.*)?$/, "Delivery partner"],
];

function metadataPath(path: string, search: string) {
  const query = new URLSearchParams(search);
  const relevant = new URLSearchParams();
  if (path === "/search") {
    const term = query.get("q")?.trim();
    if (term) relevant.set("q", term);
  } else if (path === "/products" || path.startsWith("/category/")) {
    const page = query.get("page");
    const category = path === "/products" ? query.get("category") : null;
    if (page && page !== "1") relevant.set("page", page);
    if (category) relevant.set("category", category);
    if ([...query.keys()].some((key) => key !== "page" && !(key === "category" && category))) relevant.set("filtered", "1");
  }
  return relevant.size ? `${path}?${relevant}` : path;
}

// Keeps the page title, description, canonical link, robots rule, sharing tags and structured data
// in step with the current address. The server decides them from the database (GET /api/seo), so
// product, category and homepage metadata follow whatever the admin last saved. When the server sends
// the page itself, the same tags are already in the HTML and are simply replaced here.
function apply(meta: PageMeta) {
  document.title = meta.title;
  document.head.querySelectorAll("[data-seo]").forEach((element) => element.remove());
  const added: Element[] = meta.tags.map(({ tag, attributes }) => {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    return element;
  });
  for (const data of meta.jsonLd) {
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.textContent = JSON.stringify(data);
    added.push(script);
  }
  for (const element of added) {
    element.setAttribute("data-seo", "");
    document.head.appendChild(element);
  }
}

export default function SeoManager() {
  const { pathname, search } = useLocation();
  const path = pathname.replace(/\/+$/, "") || "/";
  const privateTitle = path === "/delivery-partner/apply" ? undefined : privatePages.find(([pattern]) => pattern.test(path))?.[1];
  const seo = useSiteContent().data?.seo;
  const siteName = seo?.siteName || "GreenFarm";
  const description = privateTitle ? seo?.defaultDescription : undefined;
  const title = privateTitle ? `${privateTitle} | ${siteName}` : null;
  const key = title ? JSON.stringify([title, description]) : metadataPath(path, search);
  const applied = useRef(document.head.querySelector('meta[name="greenfarm-server-seo"]') ? key : null);
  useEffect(() => {
    if (applied.current === key) return;
    // A legacy product link can redirect client-side after its canonical metadata is already in the HTML.
    const canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (key.startsWith("/products/") && document.head.querySelector('meta[name="greenfarm-server-seo"]')
      && canonical && new URL(canonical.href).pathname === key) {
      applied.current = key;
      return;
    }
    if (title) {
      apply({ status: 200, title, robots: "noindex,nofollow", jsonLd: [], tags: [
        { tag: "meta", attributes: { name: "robots", content: "noindex,nofollow" } },
        ...(description ? [{ tag: "meta" as const, attributes: { name: "description", content: description } }] : []),
      ] });
      applied.current = key;
      return;
    }
    let current = true;
    // A newer navigation wins; if the request fails the current tags simply stay.
    seoApi.page(key).then((meta) => { if (current) { apply(meta); applied.current = key; } }, () => {});
    return () => { current = false; };
  }, [key, title, description]);
  return null;
}
