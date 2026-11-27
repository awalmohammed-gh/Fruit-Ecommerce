import { Link, useLocation } from "react-router-dom";
import { Leaf, Mail, MapPin, Phone } from "lucide-react";
import { useSiteContent } from "../hooks/useSiteContent";
import StoreIcon from "../components/brand/StoreIcon";

export default function Footer() {
  const { pathname } = useLocation();
  const catalog = pathname === "/products" || pathname.startsWith("/category/");
  const store = useSiteContent().data?.store;
  const groups = catalog ? [
    { title: "Quick Links", links: [{label:"All Products",to:"/products"},{label:"Flash Deals",to:"/deals"},{label:"Track Order",to:"/my-orders"},{label:"Become a Delivery Partner",to:"/delivery-partner/apply"}] },
    { title: "Customer Service", links: [{label:"My Account",to:"/account"},{label:"Order History",to:"/my-orders"},{label:"Addresses",to:"/my-address"},{label:"Help Center",to:"/account?tab=help"}] },
  ] : [
    { title: "Shop", links: [{label:"All Products",to:"/products"},{label:"Categories",to:"/#categories"},{label:"Deals & Offers",to:"/deals"},{label:"Fresh Picks",to:"/category/fruits-vegetables"}] },
    { title: "Help & Support", links: [{label:"My Account",to:"/account"},{label:"Track Your Order",to:"/my-orders"},{label:"Delivery Addresses",to:"/my-address"},{label:"Help Center",to:"/account?tab=help"}] },
    { title: "About GreenFarm", links: [{label:"Shop Farm Fresh",to:"/products?organic=true"},{label:"Become a Delivery Partner",to:"/delivery-partner/apply"},{label:"Partner Sign In",to:"/delivery-partner/login"}] },
  ];
  return <footer className="store-footer">
    <div className="footer-content">
      <div className="footer-brand"><Link to="/" className="footer-wordmark"><StoreIcon size={36} tile />GreenFarm</Link><p>{store?.description || "Your trusted online supermarket for fresh, quality groceries - delivered across Accra."}</p><span className="footer-grown"><Leaf aria-hidden="true" /> Fresh from farm to home</span></div>
      {groups.map(group=><div key={group.title}><h2>{group.title}</h2><ul>{group.links.map(link=><li key={link.label}>{link.to.startsWith('/#') ? <a href={link.to}>{link.label}</a> : <Link to={link.to}>{link.label}</Link>}</li>)}</ul></div>)}
      <div className="footer-contact"><h2>{catalog ? "Contact Us" : "Get in Touch"}</h2><ul>{store?.phone && <li><Phone aria-hidden="true" /><a href={`tel:${store.phone.replace(/[^\d+]/g, "")}`}>{store.phone}</a></li>}{store?.email && <li><Mail aria-hidden="true" /><a href={`mailto:${store.email}`}>{store.email}</a></li>}{store?.address && <li><MapPin aria-hidden="true" /><span>{store.address}</span></li>}</ul></div>
    </div>
    <div className="footer-bottom"><span>&copy; {new Date().getFullYear()} GreenFarm. All rights reserved.</span><span>Fresh groceries. Better living.</span></div>
  </footer>;
}
