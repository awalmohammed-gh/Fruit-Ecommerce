/**
 * PromoteBrand (/promote-your-brand, 2026-12-22): the page where a business that doesn't sell on GreenFarm asks to
 * advertise. Module: storefront pages, brand advertising. Linked from "Advertise with us" (pages/sellerCenter/
 * SellerWelcome.tsx) and the footer. Public: no account needed.
 * It says where adverts go and what happens next, then takes the business's details. Sending it starts nothing: staff
 * read it in Admin → Brand Adverts → Requests and contact the business.
 * State: the form, its problems, sending, and sent (a thank-you in its place). API: brandsApi.enquire; the server checks
 * everything again and allows a few requests an hour from one address. "fax" is a box people never see or reach: a
 * program that fills in every box gives itself away with it.
 */
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDownIcon, CircleCheckIcon, ImageIcon, LayoutGridIcon, Loader2Icon, PanelTopIcon, type LucideIcon } from "lucide-react";
import { errorMessage } from "../components/toast/toast";
import { BRAND_PLACES, brandsApi, type BrandPlace, type EnquiryInput } from "../frontApisRoute/brands";
import { useStoreContact } from "../hooks/useSiteContent";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMPTY: EnquiryInput = { company: "", contactName: "", email: "", phone: "", website: "", places: [], when: "", budget: "", message: "", fax: "" };
const ICONS: Record<BrandPlace, LucideIcon> = { "home-banner": PanelTopIcon, "home-row": ImageIcon, category: LayoutGridIcon };
const STEPS = [
  ["Tell us about it", "Fill in the form. It takes about two minutes."],
  ["We contact you", "We agree the place, the days and the price with you."],
  ["You send two pictures", "A wide one for computers and one for phones. We check them first."],
  ["Your advert runs", "It starts after we receive your payment and stops by itself on the last day."],
];
type Key = Exclude<keyof EnquiryInput, "places" | "fax">;
type Problems = Partial<Record<Key, string>>;

function check(form: EnquiryInput): Problems {
  const problems: Problems = {}, digits = form.phone.replace(/\D/g, "").length;
  if (!form.company.trim()) problems.company = "Enter your company or brand name";
  if (!form.contactName.trim()) problems.contactName = "Enter your name";
  if (!EMAIL.test(form.email.trim())) problems.email = "Enter a valid email address";
  if (!/^[+\d\s().-]+$/.test(form.phone.trim()) || digits < 7 || digits > 15) problems.phone = "Enter a valid phone number";
  if (!form.message.trim()) problems.message = "Tell us what you want to promote";
  return problems;
}
/** "goldenoil.com" is what people type; the server wants the full address. */
const webAddress = (value: string) => { const text = value.trim(); return !text || /^https:\/\//i.test(text) ? text : `https://${text.replace(/^http:\/\//i, "")}`; };

const box = "w-full rounded-xl border border-app-border bg-white px-4 py-3 text-ui-field text-gray-800 outline-none transition-colors focus:border-green-500 focus:ring-2 focus:ring-green-500/20 disabled:opacity-60 aria-invalid:border-red-500";
interface FieldProps { name: Key; label: string; optional?: boolean; hint?: string; problem?: string | undefined; children: (props: { id: string; name: string; className: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode }

/** A label, its box, and the hint or the problem under it. */
function Field({ name, label, optional, hint, problem, children }: FieldProps) {
  const id = `brand-${name}`, note = problem ?? hint;
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="text-ui-label font-semibold text-gray-700">{label}{optional && <span className="font-normal text-app-text-light"> (optional)</span>}</label>
      {children({ id, name, className: box, ...(problem && { "aria-invalid": true as const }), ...(note && { "aria-describedby": `${id}-note` }) })}
      {note && <p id={`${id}-note`} className={`text-ui-label ${problem ? "text-red-700" : "text-app-text-light"}`}>{note}</p>}
    </div>
  );
}

export default function PromoteBrand() {
  const { phone, email } = useStoreContact();
  const [form, setForm] = useState<EnquiryInput>(EMPTY);
  const [problems, setProblems] = useState<Problems>({});
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  // A second tap while the first request is on its way does nothing.
  const sending = useRef(false);
  const change = (key: Key, value: string) => { setForm((previous) => ({ ...previous, [key]: value })); setProblems((previous) => ({ ...previous, [key]: undefined })); };
  const text = (key: Key) => ({ value: form[key], disabled: busy, onChange: (event: { target: { value: string } }) => change(key, event.target.value) });
  const toggle = (place: BrandPlace) => setForm((previous) => ({ ...previous, places: previous.places.includes(place) ? previous.places.filter((entry) => entry !== place) : [...previous.places, place] }));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending.current) return;
    const found = check(form), first = Object.keys(found)[0];
    setProblems(found);
    if (first) { document.getElementById(`brand-${first}`)?.focus(); return; }
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await brandsApi.enquire({ ...form, website: webAddress(form.website) });
      setSent(true);
      window.scrollTo({ top: 0 });
    } catch (failure) {
      setError(errorMessage(failure, "We couldn't send your request. Please try again."));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  if (sent) return (
    <section className="mx-auto max-w-xl px-4 py-16 text-center sm:py-24">
      <span className="mx-auto mb-6 flex size-16 items-center justify-center rounded-full bg-green-100 text-green-700"><CircleCheckIcon className="size-8" aria-hidden="true" /></span>
      <h1 className="mb-3 text-gray-800">Thank you, we have your request</h1>
      <p role="status" className="text-ui-body leading-relaxed text-gray-700">We will contact you on {form.phone.trim()} or {form.email.trim()} to talk about the place, the days and the price. Nothing is shown and nothing is charged before you agree.</p>
      <Link to="/" className="mt-8 inline-flex items-center justify-center rounded-xl bg-green-950 px-6 py-3.5 font-semibold text-white transition-colors hover:bg-green-900">Back to the store</Link>
    </section>
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:gap-12">
        <section aria-labelledby="promote-heading">
          <p className="mb-2 text-ui-label font-semibold text-orange-700">For brands and businesses</p>
          <h1 id="promote-heading" className="mb-4 text-gray-900">Show your brand to people who shop on GreenFarm</h1>
          <p className="mb-8 max-w-prose text-ui-body leading-relaxed text-gray-700">You don't need to sell here. Send us your picture, choose your days, and it leads shoppers to your own website or to a page on GreenFarm.</p>
          {/* Phones and tablets: the form is below everything else, so this goes straight to it. */}
          <button type="button" onClick={() => document.getElementById("brand-company")?.focus()} className="mb-8 inline-flex min-h-11 items-center gap-2 rounded-xl bg-green-950 px-5 font-semibold text-white transition-colors hover:bg-green-900 lg:hidden">Go to the form <ArrowDownIcon className="size-4" aria-hidden="true" /></button>
          <h2 className="mb-3 text-ui-body font-semibold text-gray-900">Where your picture can go</h2>
          <ul className="mb-8 space-y-3">
            {BRAND_PLACES.map(({ value, label, hint }) => {
              const Icon = ICONS[value];
              return (
                <li key={value} className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-green-100 text-green-800"><Icon className="size-5" aria-hidden="true" /></span>
                  <span className="min-w-0"><strong className="block text-ui-body text-gray-900">{label}</strong><span className="text-ui-label leading-relaxed text-gray-600">{hint}</span></span>
                </li>
              );
            })}
          </ul>
          <h2 className="mb-3 text-ui-body font-semibold text-gray-900">How it works</h2>
          <ol className="space-y-3">
            {STEPS.map(([title, detail], index) => (
              <li key={title} className="flex items-start gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-green-950 text-ui-label font-semibold text-white" aria-hidden="true">{index + 1}</span>
                <span className="min-w-0"><strong className="block text-ui-body text-gray-900">{title}</strong><span className="text-ui-label leading-relaxed text-gray-600">{detail}</span></span>
              </li>
            ))}
          </ol>
          <p className="mt-8 text-ui-label leading-relaxed text-gray-600">Every paid picture is marked Advertisement. Do you sell food? <Link to="/sell#advertise" className="font-semibold text-green-800 underline underline-offset-2">Sellers can promote their own products</Link>.</p>
        </section>

        <form onSubmit={submit} noValidate aria-busy={busy} aria-labelledby="promote-form-heading" className="space-y-5 rounded-2xl border border-app-border bg-white p-5 shadow-sm sm:p-8">
          <h2 id="promote-form-heading" className="text-gray-900">Tell us what you want to promote</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field name="company" label="Company or brand" problem={problems.company}>{(props) => <input {...props} {...text("company")} maxLength={100} autoComplete="organization" required />}</Field>
            <Field name="contactName" label="Your name" problem={problems.contactName}>{(props) => <input {...props} {...text("contactName")} maxLength={80} autoComplete="name" required />}</Field>
            <Field name="phone" label="Phone" problem={problems.phone}>{(props) => <input {...props} {...text("phone")} type="tel" maxLength={25} autoComplete="tel" placeholder="024 123 4567" required />}</Field>
            <Field name="email" label="Email" problem={problems.email}>{(props) => <input {...props} {...text("email")} type="email" maxLength={254} autoComplete="email" placeholder="you@company.com" required />}</Field>
          </div>
          <Field name="message" label="What do you want to promote?" problem={problems.message}>{(props) => <textarea {...props} {...text("message")} rows={4} maxLength={1500} placeholder="Our new cooking oil, for the Easter season" required />}</Field>
          <fieldset disabled={busy} className="min-w-0">
            <legend className="mb-1.5 text-ui-label font-semibold text-gray-700">Where would you like it? <span className="font-normal text-app-text-light">(optional)</span></legend>
            <div className="flex flex-wrap gap-2">
              {BRAND_PLACES.map(({ value, label }) => {
                const chosen = form.places.includes(value);
                return (
                  <label key={value} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-ui-label font-medium transition-colors focus-within:ring-2 focus-within:ring-green-500/40 ${chosen ? "border-green-700 bg-green-50 text-green-900" : "border-app-border bg-white text-gray-700 hover:border-green-500"}`}>
                    <input type="checkbox" checked={chosen} onChange={() => toggle(value)} className="size-4 accent-green-700" />{label}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field name="when" label="When" optional>{(props) => <input {...props} {...text("when")} maxLength={80} placeholder="From March, two weeks" />}</Field>
            <Field name="budget" label="Budget" optional>{(props) => <input {...props} {...text("budget")} maxLength={60} placeholder="About GH₵1,000" />}</Field>
          </div>
          <Field name="website" label="Website" optional>{(props) => <input {...props} {...text("website")} inputMode="url" maxLength={290} autoComplete="url" placeholder="yourcompany.com" />}</Field>
          {/* Off the screen, out of the Tab order and hidden from screen readers. */}
          <div aria-hidden="true" className="absolute -left-[9999px] size-px overflow-hidden"><label>Fax<input tabIndex={-1} autoComplete="off" value={form.fax} onChange={(event) => setForm((previous) => ({ ...previous, fax: event.target.value }))} /></label></div>
          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-ui-body text-red-700">{error}</p>}
          <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-green-950 py-3.5 font-semibold text-white transition-colors hover:bg-green-900 disabled:cursor-not-allowed disabled:opacity-60">
            {busy ? <><Loader2Icon className="size-5 animate-spin" aria-hidden="true" />Sending…</> : "Send request"}
          </button>
          <p className="text-ui-label leading-relaxed text-app-text-light">We use these details only to contact you about this. You can also call <a className="underline underline-offset-2" href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a> or write to <a className="underline underline-offset-2" href={`mailto:${email}`}>{email}</a>.</p>
        </form>
      </div>
    </div>
  );
}
