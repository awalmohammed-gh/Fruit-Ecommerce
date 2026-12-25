/**
 * The product page's Customer Reviews section. Feature: storefront reviews. Used by pages/ProductPage.tsx.
 * Props: productId, onChanged (after a review is saved, so the page's rating updates) and startWriting (opened from a
 * delivered order's "Write a review").
 * Product page redesign: a score card (average out of 5, stars, "Based on N reviews" and the share of each star
 * rating as a percentage) beside the latest review; "View all reviews" shows the rest, with "Show more reviews" for
 * further pages. Reviews load once the section is near the screen. Empty: "No reviews yet" with Write a review.
 * Errors: the load error with Try again. Writing a review is unchanged: guests are sent to sign in, and only a
 * customer who received the product gets the form (the server checks this too).
 */
import { useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRightIcon, LoaderCircleIcon, PencilIcon, StarIcon } from "lucide-react";
import toast, { errorMessage } from "../toast/toast";
import { reviewsApi, type Review } from "../../frontApisRoute/reviews";
import { useCustomerAuth } from "../../context/CustomerAuthContext";
import { useResource } from "../../hooks/useResource";
import { useNearViewport } from "../../hooks/useNearViewport";

const Stars = ({ value, size = "size-4" }: { value: number; size?: string }) => (
  <span className="flex items-center gap-0.5" role="img" aria-label={`${value} out of 5 stars`}>
    {[1, 2, 3, 4, 5].map((star) => <StarIcon key={star} aria-hidden="true" className={`${size} ${star <= Math.round(value) ? "text-app-warning fill-app-warning" : "text-[#d9d4cc] fill-[#d9d4cc]"}`} />)}
  </span>
);

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join("");
const reviewDate = (value: string) => new Date(value).toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" });
/** "Today", "2 days ago" for the last four weeks, then the date. */
const ago = (value: string) => {
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000);
  if (days < 1) return "Today";
  if (days < 28) return days === 1 ? "Yesterday" : `${days} days ago`;
  return reviewDate(value);
};

// Customers who received the product can leave (or update) one review.
function ReviewForm({ productId, existing, onSaved, onCancel }: { productId: string; existing: Review | null; onSaved: () => void; onCancel: () => void }) {
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [comment, setComment] = useState(existing?.comment ?? "");
  const [saving, setSaving] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!rating || saving) return;
    setSaving(true);
    try {
      await reviewsApi.save(productId, rating, comment.trim());
      toast.success(existing ? "Your review was updated" : "Thanks for your review");
      onSaved();
    } catch (error) {
      toast.error(errorMessage(error, "Unable to save your review"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="pd-form">
      <p className="text-ui-body font-semibold text-app-green">{existing ? "Update your review" : "You bought this. How was it?"}</p>
      <div className="flex items-center gap-1 mt-2" role="radiogroup" aria-label="Your rating">
        {[1, 2, 3, 4, 5].map((star) => (
          <button key={star} type="button" role="radio" aria-checked={rating === star} aria-label={`${star} star${star === 1 ? "" : "s"}`} onClick={() => setRating(star)} className="p-1 rounded-md hover:bg-amber-50">
            <StarIcon className={`size-6 ${star <= rating ? "text-app-warning fill-app-warning" : "text-app-border"}`} aria-hidden="true" />
          </button>
        ))}
      </div>
      <label htmlFor="review-comment" className="sr-only">Your review</label>
      <textarea id="review-comment" value={comment} onChange={(event) => setComment(event.target.value)} maxLength={1000} rows={3} placeholder="What did you like? How was the freshness? (optional)"
        className="w-full mt-2 px-4 py-3 text-ui-field rounded-xl border border-app-border bg-white focus:border-app-green focus:ring-2 focus:ring-app-green/10 outline-none resize-y" />
      <div className="flex flex-wrap gap-2 mt-3">
        <button type="submit" disabled={!rating || saving} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-app-green text-white text-ui-button font-semibold hover:bg-app-green-light disabled:opacity-50">
          {saving && <LoaderCircleIcon className="size-4 animate-spin" aria-hidden="true" />}{existing ? "Update review" : "Post review"}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className="px-5 py-2.5 rounded-full text-ui-button font-semibold text-app-green hover:bg-green-50">Cancel</button>
      </div>
    </form>
  );
}

/** The product page's reviews section: the score card, the latest review, all reviews on request, and "Write a review" for whoever can. */
/** startWriting: opened from a delivered order's "Write a review", so the form opens by itself for whoever may review. */
export default function ReviewsSection({ productId, onChanged, startWriting = false }: { productId: string; onChanged?: () => void; startWriting?: boolean }) {
  const { user } = useCustomerAuth();
  const location = useLocation();
  const [pages, setPages] = useState(1);
  // "View all reviews": the reviews after the latest one, under the score card.
  const [showAll, setShowAll] = useState(false);
  const [version, setVersion] = useState(0);
  const [writingChosen, setWriting] = useState(false);
  // The form opened by startWriting stays closed once posted or cancelled.
  const [startDone, setStartDone] = useState(false);
  const { ref, near } = useNearViewport();
  const loadedPages = useRef(new Map<string, ReturnType<typeof reviewsApi.list>>());
  // Reviews load once the section is close to the screen, or straight away when the page was opened to write one.
  const wanted = near || startWriting;
  const list = useResource(wanted ? `reviews:${productId}:${pages}:${version}` : null, async () => {
    const results = await Promise.all(Array.from({ length: pages }, (_, index) => {
      const key = `${productId}:${index + 1}`;
      const cached = loadedPages.current.get(key);
      if (cached) return cached;
      const pending = reviewsApi.list(productId, index + 1).catch((error: unknown) => {
        if (loadedPages.current.get(key) === pending) loadedPages.current.delete(key);
        throw error;
      });
      loadedPages.current.set(key, pending);
      return pending;
    }));
    return { ...results[results.length - 1]!, reviews: results.flatMap((result) => result.reviews) };
  });
  // Scoped to the shopper and product: another account's own review is never offered for editing.
  const mine = useResource(wanted && user ? `my-review:${productId}:${user._id}:${version}` : null, () => reviewsApi.mine(productId), user ? `${productId}:${user._id}` : null);
  const summary = list.data?.summary;
  const ownReview = user && !mine.loading ? mine.data : null;
  const canReview = !!ownReview?.canReview;
  const existing = ownReview?.review ?? null;
  const writing = writingChosen || (startWriting && canReview && !startDone);
  const closeForm = () => { setWriting(false); setStartDone(true); };

  // "Write a review": signs a guest in (and brings them back), or opens the form for a customer who received it.
  const writeButton = (label: string) => !user
    ? <Link to="/login" state={{ from: location.pathname + location.search + location.hash }} className="pd-write"><PencilIcon aria-hidden="true" />{label}</Link>
    : canReview && !writing ? <button type="button" className="pd-write" onClick={() => setWriting(true)}><PencilIcon aria-hidden="true" />{existing ? "Edit your review" : label}</button>
    : null;
  const form = writing && canReview && <ReviewForm key={existing?._id ?? "new"} productId={productId} existing={existing}
    onCancel={closeForm} onSaved={() => { loadedPages.current.clear(); closeForm(); setVersion((value) => value + 1); onChanged?.(); }} />;

  // One review as a card: initials, name, stars, how long ago, the comment and "Verified purchase".
  const reviewCard = (review: Review) => (
    <article key={review._id} className="pd-review">
      <div className="pd-avatar" aria-hidden="true">{initials(review.authorName)}</div>
      <div className="min-w-0">
        <p className="pd-review-name">{review.authorName}</p>
        <div className="pd-review-meta"><Stars value={review.rating} /><time dateTime={review.createdAt} title={reviewDate(review.createdAt)}>{ago(review.createdAt)}</time></div>
        {review.comment && <p className="pd-review-text">{review.comment}</p>}
        <p className="pd-review-verified">Verified purchase</p>
      </div>
    </article>
  );
  const reviews = list.data?.reviews ?? [];
  const percent = (star: 1 | 2 | 3 | 4 | 5) => summary?.count ? Math.round((summary.stars[star] / summary.count) * 100) : 0;
  const moreToLoad = !!list.data && list.data.pagination.page < list.data.pagination.totalPages;

  return (
    <section ref={ref} className="pd-reviews-block" aria-labelledby="reviews-heading">
      <div className="pd-reviews-head">
        <h2 id="reviews-heading">Customer Reviews</h2>
        {summary && <div className="pd-reviews-actions">
          {summary.count > 0 && writeButton("Write a review")}
          {summary.count > 1 && <button type="button" className="pd-view-all" aria-expanded={showAll} aria-controls="pd-all-reviews" onClick={() => setShowAll(!showAll)}>
            {showAll ? "Show fewer reviews" : "View all reviews"}<ArrowRightIcon aria-hidden="true" data-open={showAll} />
          </button>}
        </div>}
      </div>

      {list.error ? (
        <div role="alert" className="pd-reviews-note text-red-700">{list.error} <button type="button" onClick={list.reload} className="underline">Try again</button></div>
      ) : !summary ? (
        <p role="status" className="pd-reviews-note">Loading reviews…</p>
      ) : (
        <>
          <div className="pd-reviews-grid">
            <div className="pd-score">
              <div className="pd-score-big">
                <p><strong>{summary.average.toFixed(1)}</strong><span> / 5</span></p>
                <Stars value={summary.average} size="size-5" />
                <span>{summary.count ? `Based on ${summary.count} review${summary.count === 1 ? "" : "s"}` : "No reviews yet"}</span>
              </div>
              <div className="pd-bars">
                {([5, 4, 3, 2, 1] as const).map((star) => (
                  <div key={star} className="pd-bar">
                    <span>{star}<StarIcon aria-hidden="true" /></span>
                    <div><span style={{ width: `${percent(star)}%` }} /></div>
                    <span>{percent(star)}%</span>
                  </div>
                ))}
              </div>
            </div>
            {reviews[0] ? <div className="pd-review-card">{reviewCard(reviews[0])}</div> : (
              <div className="pd-review-card pd-reviews-empty">
                <p>No reviews yet</p>
                <p>Be the first to review this product after purchase.</p>
                {writeButton("Write a review")}
              </div>
            )}
          </div>
          {form}
          {showAll && reviews.length > 1 && (
            <div id="pd-all-reviews" className="pd-reviews-list">
              {reviews.slice(1).map((review) => <div key={review._id} className="pd-review-card">{reviewCard(review)}</div>)}
            </div>
          )}
          {showAll && moreToLoad && (
            <button type="button" onClick={() => setPages((value) => value + 1)} disabled={list.loading} className="pd-more">
              {list.loading ? "Loading…" : "Show more reviews"}
            </button>
          )}
        </>
      )}
      {/* Signed in but can't review: say why there's no button rather than hiding it silently. */}
      {ownReview?.ownShop
        ? <p className="pd-reviews-note">You can't review products from a shop you work for.</p>
        : ownReview && !canReview && !!summary?.count && <p className="pd-reviews-note">You can review this product once it has been delivered to you.</p>}
    </section>
  );
}
