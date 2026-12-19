/**
 * Steps 1–4 of the seller onboarding (seller onboarding redesign). Module: seller onboarding.
 * Used only by pages/sellerCenter/SellerApply.tsx, which owns the values, saves each step and moves between them.
 *
 *   - AccountStep: the signed-in GreenFarm account (sign out if it's the wrong one), full name and phone, and, for an
 *     account whose email isn't confirmed yet, a one-time code sent by email (POST …/email-code, …/verify-email)
 *     with a resend countdown.
 *   - BusinessStep: name, shop address (filled in from the name as it's typed and kept in step with it until the
 *     applicant types their own; when it's taken, the free address GreenFarm suggests, such as name-2, is used
 *     instead, or offered when the applicant typed their own; "Use my business name" goes back to the automatic
 *     address; checked for availability as it's typed; locked when the application replaces an earlier business), business type cards, registration status and number,
 *     partner or member count for partnerships and cooperatives, optional TIN, description, and the optional logo
 *     and cover image (uploaded straight away, with progress, preview, replace and remove).
 *   - LocationStep: Ghana only; region, city, address, GhanaPost digital address, where the business operates from,
 *     pickup directions, business phone, WhatsApp ("same as business phone"), business email, another phone.
 *   - CategoriesStep: GreenFarm's store categories, searchable: one main category and up to 10 more.
 * Props: values and errors of the section, update(patch), the application view, and onApplication for the
 * responses of uploads and email confirmation. Reusable: no.
 * Security: none here. The server checks each value, file and code again and decides what is stored.
 */
import { useEffect, useMemo, useState } from "react";
import { CheckIcon, MailCheckIcon, SearchIcon, XIcon } from "lucide-react";
import { errorMessage } from "../../../components/toast/toast";
import type { AuthUser } from "../../../frontApisRoute/auth";
import { sellerApplicationApi, type SellerApplication } from "../../../frontApisRoute/sellerApplication";
import {
  COVER_MAX_BYTES, LOGO_MAX_BYTES, MAX_ADDITIONAL_CATEGORIES, MIN_DESCRIPTION, businessTypes, ghanaRegions, needsMemberCount,
  followsName, operationTypes, registrationStatuses, slugFromName, slugInput, usableSlug,
  type AccountValues, type BusinessValues, type CategoryValues, type FieldErrors, type LocationValues,
} from "../../../utils/sellerApplicationForm";
import { ChoiceCards, Field, ImageUpload, SelectInput, TextArea, TextInput } from "./fields";
import { fieldLimits } from "./values";

interface StepProps<T> {
  values: T;
  errors: FieldErrors;
  update: (patch: Partial<T>) => void;
  application: SellerApplication;
  onApplication: (application: SellerApplication) => void;
}

/** Step 1: the account, its contact details, and confirming the email address. */
export function AccountStep({ values, errors, update, application, onApplication, user, onSignOut }: StepProps<AccountValues> & {
  user: AuthUser; onSignOut: () => void;
}) {
  return (
    <div className="sc-fields">
      <div className="sc-account">
        <span className="sc-account-avatar" aria-hidden="true">{user.fullName.charAt(0).toUpperCase()}</span>
        <div>
          <p className="sc-account-name">{user.fullName}</p>
          <p className="sc-account-email">{application.account.email}</p>
        </div>
        <button type="button" className="sc-link-button" onClick={onSignOut}>Not you? Sign out</button>
      </div>
      <div className="sc-field-grid">
        <TextInput id="ob-fullName" label="Your full name" value={values.fullName} maxLength={fieldLimits.fullName}
          autoComplete="name" error={errors.fullName} onChange={(fullName) => update({ fullName })}
          hint="The person GreenFarm contacts about this application." />
        <TextInput id="ob-phone" label="Your phone number" type="tel" inputMode="tel" autoComplete="tel" value={values.phone}
          maxLength={fieldLimits.phone} error={errors.phone} onChange={(phone) => update({ phone })} placeholder="024 123 4567" />
      </div>
      <EmailConfirmation application={application} onApplication={onApplication} error={errors.email} />
      <p className="sc-hint">
        Your shopping, orders and saved addresses stay as they are. Seller access is added to this account once GreenFarm
        approves your application.
      </p>
    </div>
  );
}

/** The account's email: confirmed, or confirmed now with a 6-digit code sent to it. */
function EmailConfirmation({ application, onApplication, error }: {
  application: SellerApplication; onApplication: (application: SellerApplication) => void; error?: string;
}) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState<"" | "send" | "verify">("");
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  // Without email on the server there is nothing to confirm (the server doesn't ask for it either).
  if (!application.account.emailVerificationRequired) return null;
  if (application.account.emailVerified) {
    return (
      <p className="ob-verified" role="status">
        <MailCheckIcon aria-hidden="true" /> <span><strong>{application.account.email}</strong> is confirmed.</span>
      </p>
    );
  }

  async function send() {
    setBusy("send");
    setProblem("");
    try {
      const answer = await sellerApplicationApi.sendEmailCode();
      if (answer.verified) { onApplication((await sellerApplicationApi.get()).application!); return; }
      setSent(true);
      setMessage(answer.message);
      setWait(answer.resendIn ?? 60);
      window.requestAnimationFrame(() => document.getElementById("ob-code")?.focus());
    } catch (failure) { setProblem(errorMessage(failure, "We couldn't send the code. Please try again.")); }
    finally { setBusy(""); }
  }
  async function verify() {
    if (!/^\d{6}$/.test(code.trim())) { setProblem("Enter the 6-digit code from the email"); return; }
    setBusy("verify");
    setProblem("");
    try { onApplication((await sellerApplicationApi.verifyEmail(code.trim())).application); }
    catch (failure) { setProblem(errorMessage(failure, "That code didn't work. Please try again.")); }
    finally { setBusy(""); }
  }

  const shown = problem || error;
  return (
    <section className={`ob-email${shown ? " has-error" : ""}`} aria-labelledby="ob-email-title">
      <h3 id="ob-email-title" className="sc-label">Confirm your email address</h3>
      <p className="sc-hint">
        GreenFarm sends decisions about your application to <strong>{application.account.email}</strong>. We'll email you a
        6-digit code to make sure it reaches you.
      </p>
      {sent && message && <p className="ob-note" role="status">{message}. It expires in 10 minutes.</p>}
      {sent && (
        <div className="ob-code-row">
          <label className="sc-visually-hidden" htmlFor="ob-code">6-digit code</label>
          <input id="ob-code" className="sc-input ob-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
            placeholder="123456" aria-invalid={Boolean(shown)} aria-describedby={shown ? "ob-code-error" : undefined}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
            onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void verify(); } }} />
          <button type="button" className="sc-button sc-button-primary sc-button-small" onClick={verify} disabled={Boolean(busy)}>
            {busy === "verify" ? "Checking…" : "Confirm"}
          </button>
        </div>
      )}
      <button type="button" className={sent ? "sc-link-button" : "sc-button sc-button-ghost sc-button-small"} onClick={send}
        disabled={Boolean(busy) || wait > 0}>
        {busy === "send" ? "Sending…" : wait > 0 ? `Send a new code in ${wait}s` : sent ? "Send a new code" : "Email me a code"}
      </button>
      {shown && <p className="sc-error" id="ob-code-error" role="alert">{shown}</p>}
    </section>
  );
}

type SlugAnswer = { slug: string; available: boolean; message?: string; suggestion?: string };

/** Step 2: what the business is, how it's registered, and how it looks on GreenFarm. */
export function BusinessStep({ values, errors, update, application, onApplication, slugError }: StepProps<BusinessValues> & { slugError?: string }) {
  const locked = application.business.slugLocked;
  // The address follows the name until the applicant types their own.
  const [slugEdited, setSlugEdited] = useState(!followsName(values.slug, values.name));
  const [answer, setAnswer] = useState<SlugAnswer | null>(null);
  // Set when the automatic address was taken and GreenFarm's free suggestion replaced it.
  const [adjusted, setAdjusted] = useState<{ from: string; to: string } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const slug = values.slug.trim().toLowerCase();

  // Ask whether the shop address is free once typing pauses. An automatic address that's taken is swapped for the
  // free one the server suggests; an address the applicant typed is left alone (the suggestion is offered below it).
  useEffect(() => {
    if (locked || !usableSlug(slug)) return;
    let active = true;
    const timer = window.setTimeout(() => {
      sellerApplicationApi.checkSlug(slug).then(
        (result) => {
          if (!active) return;
          setAnswer(result);
          if (!slugEdited && !result.available && result.suggestion) {
            setAdjusted({ from: result.slug, to: result.suggestion });
            update({ slug: result.suggestion });
          }
        },
        () => { if (active) setFailed(slug); },
      );
    }, 450);
    return () => { active = false; window.clearTimeout(timer); };
    // Runs again only when the address changes; slugEdited and update are read as they are at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, locked]);

  const slugStatus = locked || !usableSlug(slug) ? null
    : answer?.slug === slug ? (answer.available ? { tone: "available", text: "Available" } : { tone: "unavailable", text: answer.message ?? "That shop address is taken" })
    : failed === slug ? { tone: "error", text: "We couldn't check this address right now. We'll check it again when you continue." }
    : { tone: "checking", text: "Checking…" };

  function changeName(name: string) {
    update({ name, ...(!slugEdited && !locked ? { slug: slugFromName(name) } : {}) });
  }
  /** Goes back to the address made from the business name, which then follows the name again. */
  function followNameAgain() {
    setSlugEdited(false);
    update({ slug: slugFromName(values.name) });
  }
  const nameSlug = slugFromName(values.name);
  const suggestion = slugEdited && answer?.slug === slug && !answer.available ? answer.suggestion : undefined;
  function changeType(type: string) {
    update({ type, ...(type === "registered_company" ? { registrationStatus: "registered" } : {}), ...(needsMemberCount(type) ? {} : { memberCount: "" }) });
  }
  const registered = values.registrationStatus === "registered";
  const showNumber = registered || values.registrationStatus === "in_progress";
  const statusOptions = values.type === "registered_company" ? registrationStatuses.filter((item) => item.value === "registered") : registrationStatuses;

  return (
    <div className="sc-fields">
      <TextInput id="ob-name" label="Business or shop name" value={values.name} maxLength={fieldLimits.name} autoComplete="organization"
        error={errors.name} onChange={changeName} hint="As shoppers will see it. After approval, contact GreenFarm to change it." />
      <TextInput id="ob-slug" label="Shop address" value={values.slug} maxLength={fieldLimits.slug} autoCapitalize="none" spellCheck={false}
        readOnly={locked} error={slugError || errors.slug}
        onChange={(value) => { const next = slugInput(value); setSlugEdited(next !== ""); setAdjusted(null); update({ slug: next }); }}
        onBlur={() => { if (values.slug !== values.slug.replace(/-+$/, "")) update({ slug: values.slug.replace(/-+$/, "") }); }}
        hint={locked ? "Your shop keeps the address it had before, so existing links still work."
          : <>{slugEdited ? "" : "Filled in from your business name. "}Your shop's link: <span className="sc-mono">{window.location.host}/vendors/{values.slug || "your-shop"}</span>. Lowercase letters, numbers and hyphens.</>}
        after={!locked && (
          <>
            {!errors.slug && !slugError && slugStatus && (
              <p className={`sc-slug sc-slug-${slugStatus.tone}`} role="status">
                {slugStatus.tone === "available" && <CheckIcon aria-hidden="true" />} {slugStatus.text}
                {slugStatus.tone === "available" && adjusted?.to === slug && <span className="ob-slug-note"> · “{adjusted.from}” is taken, so we added a number.</span>}
              </p>
            )}
            {(suggestion || (slugEdited && nameSlug && nameSlug !== slug)) && (
              <p className="ob-slug-actions">
                {suggestion && <button type="button" className="sc-link-button" onClick={() => update({ slug: suggestion })}>Use “{suggestion}”</button>}
                {slugEdited && nameSlug && nameSlug !== slug && <button type="button" className="sc-link-button" onClick={followNameAgain}>Use my business name</button>}
              </p>
            )}
          </>
        )} />
      <ChoiceCards id="ob-type" legend="Business type" error={errors.type} value={values.type} onChange={changeType} options={businessTypes}
        hint="This decides which registration details and documents GreenFarm asks for." />
      {needsMemberCount(values.type) && (
        <TextInput id="ob-memberCount" label={values.type === "partnership" ? "Number of partners" : "Number of members"} inputMode="numeric"
          value={values.memberCount} maxLength={fieldLimits.memberCount} error={errors.memberCount}
          onChange={(memberCount) => update({ memberCount: memberCount.replace(/\D/g, "") })} />
      )}
      <div className="sc-field-grid">
        <SelectInput id="ob-registrationStatus" label="Registration status" placeholder="Choose a status" value={values.registrationStatus}
          options={statusOptions} error={errors.registrationStatus}
          onChange={(registrationStatus) => update({ registrationStatus, ...(registrationStatus === "not_registered" ? { registrationNumber: "" } : {}) })}
          hint="With the Office of the Registrar of Companies (ORC)." />
        {showNumber && (
          <TextInput id="ob-registrationNumber" label="Registration number" optional={!registered} value={values.registrationNumber}
            maxLength={fieldLimits.registrationNumber} error={errors.registrationNumber} onChange={(registrationNumber) => update({ registrationNumber })}
            hint={registered ? "As printed on your certificate." : "If you already have one."} />
        )}
      </div>
      <TextInput id="ob-tin" label="Tax Identification Number (TIN)" optional value={values.tin} maxLength={fieldLimits.tin}
        autoCapitalize="characters" error={errors.tin} onChange={(tin) => update({ tin: tin.toUpperCase() })}
        hint="From the Ghana Revenue Authority, e.g. P0012345678, or your Ghana Card PIN." />
      <TextArea id="ob-description" label="About your business" value={values.description} maxLength={fieldLimits.description}
        minLength={MIN_DESCRIPTION} error={errors.description} onChange={(description) => update({ description })}
        hint="Shown on your shop page: what you sell, where it comes from, what makes it good." />
      <div className="ob-branding">
        <ImageUpload kind="logo" title="Logo" url={application.business.logo} maxBytes={LOGO_MAX_BYTES} businessName={values.name}
          hint="A square JPG, PNG or WebP, up to 2 MB."
          upload={async (file, onProgress) => onApplication((await sellerApplicationApi.uploadImage("logo", file, onProgress)).application)}
          remove={async () => onApplication((await sellerApplicationApi.removeImage("logo")).application)} />
        <ImageUpload kind="cover" title="Cover image" url={application.business.cover} maxBytes={COVER_MAX_BYTES} businessName={values.name}
          hint="The banner across the top of your shop page. Recommended 1600 × 600 pixels; JPG, PNG or WebP, up to 5 MB. You can change it later from your seller dashboard."
          upload={async (file, onProgress) => onApplication((await sellerApplicationApi.uploadImage("cover", file, onProgress)).application)}
          remove={async () => onApplication((await sellerApplicationApi.removeImage("cover")).application)} />
      </div>
    </div>
  );
}

/** Step 3: where the business is and how to reach it. */
export function LocationStep({ values, errors, update, application }: StepProps<LocationValues>) {
  const [sameAsPhone, setSameAsPhone] = useState(Boolean(values.whatsapp) && values.whatsapp === values.businessPhone);
  function changePhone(businessPhone: string) {
    update({ businessPhone, ...(sameAsPhone ? { whatsapp: businessPhone } : {}) });
  }
  return (
    <div className="sc-fields">
      <div className="sc-field-grid">
        <Field id="ob-country" label="Country">
          {(control) => <input {...control} className="sc-input" value="Ghana" readOnly aria-describedby="ob-country-note" />}
        </Field>
        <SelectInput id="ob-region" label="Region" placeholder="Choose a region" value={values.region} error={errors.region}
          options={ghanaRegions.map((region) => ({ value: region, label: region }))} onChange={(region) => update({ region })} />
      </div>
      <p className="sc-hint" id="ob-country-note">GreenFarm currently accepts sellers based in Ghana.</p>
      <div className="sc-field-grid">
        <TextInput id="ob-city" label="City or town" value={values.city} maxLength={fieldLimits.city} autoComplete="address-level2"
          error={errors.city} onChange={(city) => update({ city })} />
        <TextInput id="ob-digitalAddress" label="GhanaPost digital address" optional value={values.digitalAddress} placeholder="GA-123-4567"
          maxLength={fieldLimits.digitalAddress} autoCapitalize="characters" error={errors.digitalAddress}
          onChange={(digitalAddress) => update({ digitalAddress: digitalAddress.toUpperCase() })} hint="From the GhanaPost GPS app." />
      </div>
      <TextInput id="ob-address" label="Business address" value={values.address} maxLength={fieldLimits.address} autoComplete="street-address"
        error={errors.address} onChange={(address) => update({ address })}
        hint="Street, area or landmark. Kept private: shoppers only see your city and region." />
      <ChoiceCards id="ob-operationType" legend="Where does your business operate from?" columns={3} error={errors.operationType}
        value={values.operationType} onChange={(operationType) => update({ operationType })} options={operationTypes} />
      <TextArea id="ob-pickupNotes" label="Pickup directions" optional rows={3} value={values.pickupNotes} maxLength={fieldLimits.pickupNotes}
        error={errors.pickupNotes} onChange={(pickupNotes) => update({ pickupNotes })}
        hint="Anything a GreenFarm rider should know when collecting orders, e.g. opening hours or which gate to use." />
      <div className="sc-field-grid">
        <TextInput id="ob-businessPhone" label="Business phone" type="tel" inputMode="tel" autoComplete="tel" value={values.businessPhone}
          maxLength={fieldLimits.phone} error={errors.businessPhone} onChange={changePhone} hint="GreenFarm and riders call this number." />
        <TextInput id="ob-whatsapp" label="WhatsApp number" type="tel" inputMode="tel" value={values.whatsapp} readOnly={sameAsPhone}
          maxLength={fieldLimits.phone} error={errors.whatsapp} onChange={(whatsapp) => update({ whatsapp })}
          after={
            <label className="ob-check">
              <input type="checkbox" checked={sameAsPhone}
                onChange={(event) => { setSameAsPhone(event.target.checked); if (event.target.checked) update({ whatsapp: values.businessPhone }); }} />
              Same as business phone
            </label>
          } />
      </div>
      <div className="sc-field-grid">
        <TextInput id="ob-businessEmail" label="Business email" type="email" inputMode="email" autoComplete="email" value={values.businessEmail}
          maxLength={fieldLimits.email} error={errors.businessEmail} onChange={(businessEmail) => update({ businessEmail })}
          after={!values.businessEmail && (
            <button type="button" className="sc-link-button ob-inline-link" onClick={() => update({ businessEmail: application.account.email })}>
              Use {application.account.email}
            </button>
          )} />
        <TextInput id="ob-alternativePhone" label="Another phone number" optional type="tel" inputMode="tel" value={values.alternativePhone}
          maxLength={fieldLimits.phone} error={errors.alternativePhone} onChange={(alternativePhone) => update({ alternativePhone })}
          hint="Someone GreenFarm can call if the business phone doesn't answer." />
      </div>
    </div>
  );
}

/** Step 4: the main category and up to 10 more, from GreenFarm's store categories. */
export function CategoriesStep({ values, errors, update, categories, loadError, onRetry }: StepProps<CategoryValues> & {
  categories: { slug: string; name: string }[] | null; loadError: string | null; onRetry: () => void;
}) {
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (categories ?? []).filter((item) => !term || item.name.toLowerCase().includes(term));
  }, [categories, query]);
  const nameOf = (slug: string) => categories?.find((item) => item.slug === slug)?.name ?? slug;

  if (!categories) {
    return loadError ? (
      <div className="sc-notice sc-notice-warning" role="alert">
        <p>{loadError}</p>
        <button type="button" className="sc-button sc-button-ghost sc-button-small" onClick={onRetry}>Try again</button>
      </div>
    ) : <p className="sc-hint" role="status">Loading categories…</p>;
  }

  function choosePrimary(primary: string) {
    update({ primary, additional: values.additional.filter((slug) => slug !== primary) });
  }
  function toggle(slug: string, on: boolean) {
    update({ additional: on ? [...values.additional, slug] : values.additional.filter((item) => item !== slug) });
  }
  const full = values.additional.length >= MAX_ADDITIONAL_CATEGORIES;

  return (
    <div className="sc-fields">
      <div className="ob-search">
        <SearchIcon aria-hidden="true" />
        <label className="sc-visually-hidden" htmlFor="ob-category-search">Search categories</label>
        <input id="ob-category-search" type="search" className="sc-input" placeholder="Search categories" value={query}
          onChange={(event) => setQuery(event.target.value)} />
      </div>
      {(values.primary || values.additional.length > 0) && (
        <div className="ob-chosen" aria-label="Chosen categories">
          {values.primary && <span className="ob-chip is-primary">{nameOf(values.primary)} <small>Main</small></span>}
          {values.additional.map((slug) => (
            <span key={slug} className="ob-chip">
              {nameOf(slug)}
              <button type="button" onClick={() => toggle(slug, false)} aria-label={`Remove ${nameOf(slug)}`}><XIcon aria-hidden="true" /></button>
            </span>
          ))}
        </div>
      )}
      <fieldset className="ob-choices" aria-describedby={errors.primary ? "ob-primary-error" : "ob-primary-hint"}>
        <legend className="sc-label">Main category</legend>
        <p className="sc-hint" id="ob-primary-hint">What you sell most. Shoppers find your shop under it.</p>
        <div className="ob-category-grid">
          {shown.map((item) => (
            <label key={item.slug} className={`ob-category${values.primary === item.slug ? " is-selected" : ""}`}>
              <input type="radio" name="ob-primary" value={item.slug} checked={values.primary === item.slug} onChange={() => choosePrimary(item.slug)} />
              {item.name}
            </label>
          ))}
        </div>
        {errors.primary && <p className="sc-error" id="ob-primary-error" role="alert">{errors.primary}</p>}
      </fieldset>
      <fieldset className="ob-choices" aria-describedby="ob-additional-hint">
        <legend className="sc-label">Other categories <span className="sc-optional">Optional</span></legend>
        <p className="sc-hint" id="ob-additional-hint">
          Anything else you sell, up to {MAX_ADDITIONAL_CATEGORIES}. {values.additional.length} chosen.
        </p>
        <div className="ob-category-grid">
          {shown.filter((item) => item.slug !== values.primary).map((item) => {
            const checked = values.additional.includes(item.slug);
            return (
              <label key={item.slug} className={`ob-category${checked ? " is-selected" : ""}${!checked && full ? " is-disabled" : ""}`}>
                <input type="checkbox" checked={checked} disabled={!checked && full} onChange={(event) => toggle(item.slug, event.target.checked)} />
                {item.name}
              </label>
            );
          })}
        </div>
        {errors.additional && <p className="sc-error" role="alert">{errors.additional}</p>}
      </fieldset>
      {shown.length === 0 && <p className="sc-hint" role="status">No category matches "{query}".</p>}
    </div>
  );
}
