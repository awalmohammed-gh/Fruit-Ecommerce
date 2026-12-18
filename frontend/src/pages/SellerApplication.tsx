/**
 * Seller application form (/sell/apply, inside the Seller Center layout). Module: seller onboarding.
 * Reuses customer sign-up and submits business information for the signed-in owner (POST /api/vendors/apply).
 * Seller Center Phase A moved it from /sell (now the welcome page) and points its sign-in links at the Seller Center
 * sign-in page; Phase B replaces this single form with the guided, step-by-step application.
 */
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useCustomerAuth } from "../context/CustomerAuthContext";
import { errorMessage } from "../components/toast/toast";
import { sellerApi } from "../frontApisRoute/vendors";
import { SellerField, sellerButton, sellerCard } from "./seller/SellerForms";

export default function SellerApplication() {
  const {
    user,
    loading,
    error: sessionError,
    retrySession,
  } = useCustomerAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [customSlug, setCustomSlug] = useState<string | null>(null);
  const slug =
    customSlug ??
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 60)
      .replace(/-$/, "");

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const values = new FormData(event.currentTarget);
    const field = (name: string) => String(values.get(name) ?? "").trim();
    setBusy(true);
    setError("");
    try {
      const { vendor } = await sellerApi.apply({
        businessName: field("businessName"),
        slug,
        location: field("location"),
        businessCategory: field("businessCategory"),
        businessPhone: field("businessPhone"),
      });
      navigate(`/seller/${vendor.slug}`, { replace: true });
    } catch (failure) {
      setError(errorMessage(failure, "Unable to submit your application"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:py-14">
      <h1 className="text-3xl font-bold">Sell on GreenFarm</h1>
      <p className="mt-3 text-app-text-light">
        Apply with your business details. After approval, complete your seller
        profile and add your first product.
      </p>
      <section className={`${sellerCard} mt-6`} aria-label="Seller application">
        {loading ? (
          <p role="status">Checking your account…</p>
        ) : sessionError ? (
          <>
            <p role="alert">{sessionError}</p>
            <button
              type="button"
              onClick={retrySession}
              className="mt-3 underline"
            >
              Try again
            </button>
          </>
        ) : !user ? (
          <div className="space-y-4">
            <p>
              Use the GreenFarm account with your business email, or create one
              to apply.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <Link
                className={sellerButton}
                to="/sell/sign-in?mode=signup"
                state={{ from: "/sell/apply" }}
              >
                Create an account
              </Link>
              <Link className="underline" to="/sell/sign-in" state={{ from: "/sell/apply" }}>
                Sign in
              </Link>
            </div>
          </div>
        ) : (
          <form className="space-y-4" onSubmit={apply}>
            <p>
              Applying with <strong>{user.email}</strong>
            </p>
            <SellerField
              name="businessName"
              label="Business name"
              required
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <SellerField
              name="slug"
              label="Business slug"
              required
              maxLength={60}
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              value={slug}
              onChange={(event) =>
                setCustomSlug(event.target.value.toLowerCase())
              }
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <SellerField
                name="location"
                label="City or region"
                required
                maxLength={120}
              />
              <SellerField
                name="businessCategory"
                label="Business category"
                required
                maxLength={80}
              />
            </div>
            <SellerField
              name="businessPhone"
              label="Business phone"
              required
              type="tel"
              maxLength={25}
            />
            {error && (
              <p role="alert" className="text-red-700">
                {error}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-4">
              <button className={sellerButton} disabled={busy}>
                {busy ? "Submitting…" : "Submit application"}
              </button>
              <Link to="/seller" className="underline">
                Seller dashboard
              </Link>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
