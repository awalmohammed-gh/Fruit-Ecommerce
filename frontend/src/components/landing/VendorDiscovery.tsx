/** Small, lazy-loaded homepage sample of recently joined independent sellers. */
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { publicVendorsApi } from "../../frontApisRoute/vendors";
import { useNearViewport } from "../../hooks/useNearViewport";
import { useResource } from "../../hooks/useResource";
import VendorCard from "../common/VendorCard";

export default function VendorDiscovery() {
  const { ref, near } = useNearViewport(true, { margin: "480px" });
  const { data } = useResource(near ? "home-recent-vendors" : null, () => publicVendorsApi.list({ independent: true, limit: 4 }));
  return <section ref={ref} aria-labelledby="home-sellers-heading" className="rounded-3xl border border-app-border bg-app-cream p-5 sm:p-8">
    <div className="home-section-heading">
      <div>
        <h2 id="home-sellers-heading">{data?.vendors.length ? "Meet our newest sellers" : "Explore GreenFarm sellers"}</h2>
        <p className="home-section-detail">Discover the local businesses behind the products.</p>
      </div>
      <Link to="/vendors" className="home-section-link">Browse vendors <ArrowRight aria-hidden="true" /></Link>
    </div>
    {!!data?.vendors.length && <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {data.vendors.map(vendor => <li key={vendor.slug}><VendorCard vendor={vendor} /></li>)}
    </ul>}
    <Link to="/sell" className="mt-5 inline-flex items-center gap-2 text-ui-button font-semibold text-app-green underline-offset-4 hover:underline">Become a seller <ArrowRight className="size-4" aria-hidden="true" /></Link>
  </section>;
}
