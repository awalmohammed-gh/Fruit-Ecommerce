/**
 * NotFound: the "We couldn't find that page" view for unknown addresses, deleted products and disabled categories.
 * Module: pages. NotFoundView takes a title and text (the shop page uses it for a missing seller). The server marks
 * these pages 404 and noindex.
 */
import { Link } from "react-router-dom";
import { ArrowRight, Home } from "lucide-react";
import * as m from "motion/react-m";
import { fadeUp } from "../components/common/motion";
import { notFoundPicture } from "../assets/illustrations";

// Unknown addresses, deleted products and disabled categories. The server marks these pages 404 and noindex.
export function NotFoundView({ title = "We couldn't find that page", text = "The page may have moved, or the link may be out of date. There's plenty more fresh food in the market." }: { title?: string; text?: string }) {
  return (
    <m.section initial="hidden" animate="show" variants={fadeUp} className="max-w-xl mx-auto px-6 py-10 sm:py-14 text-center" aria-labelledby="not-found-heading">
      {/* Decorative ("404 error" is drawn in it): the heading says the same in words. */}
      <img {...notFoundPicture} sizes="(min-width: 640px) 480px, calc(100vw - 48px)" alt="" decoding="async" className="mx-auto mb-6 w-full max-w-[30rem] h-auto" />
      <h1 id="not-found-heading" className="font-serif text-ui-page text-app-green">{title}</h1>
      <p className="text-ui-body text-app-text-light mt-3 mb-8 leading-relaxed">{text}</p>
      <div className="flex flex-col sm:flex-row gap-3 justify-center">
        <Link to="/products" className="inline-flex gap-2 items-center justify-center rounded-full bg-app-green text-white px-6 py-3 text-ui-button font-semibold hover:bg-app-green-light">Browse groceries <ArrowRight className="size-4" aria-hidden="true" /></Link>
        <Link to="/" className="inline-flex gap-2 items-center justify-center rounded-full border border-app-green/20 text-app-green px-6 py-3 text-ui-button font-semibold hover:bg-green-50"><Home className="size-4" aria-hidden="true" /> Back to home</Link>
      </div>
    </m.section>
  );
}

const NotFound = () => <NotFoundView />;
export default NotFound;
