import { useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { LoaderCircleIcon, PencilIcon, StarIcon } from "lucide-react";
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

/** The product page's reviews card: summary, the reviews themselves, and "Write a review" for whoever can. */
/** startWriting: opened from a delivered order's "Write a review", so the form opens by itself for whoever may review. */
export default function ReviewsSection({ productId, onChanged, startWriting = false }: { productId: string; onChanged?: () => void; startWriting?: boolean }) {
  const { user } = useCustomerAuth();
  const location = useLocation();
  const [pages, setPages] = useState(1);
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
  const mine = useResource(wanted && user ? `my-review:${productId}:${user._id}:${version}` : null, () => reviewsApi.mine(productId));
  const summary = list.data?.summary;
  const maxCount = Math.max(1, ...Object.values(summary?.stars ?? {}));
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

  return (
    <section ref={ref} className="pd-reviews-card" aria-labelledby="reviews-heading">
      <div className="pd-reviews-head">
        <h2 id="reviews-heading">Customer Reviews</h2>
        {summary && <span>{summary.count} review{summary.count === 1 ? "" : "s"}</span>}
      </div>

      {list.error ? (
        <div role="alert" className="text-ui-body text-red-700 mt-4">{list.error} <button type="button" onClick={list.reload} className="underline">Try again</button></div>
      ) : !summary ? (
        <p role="status" className="pd-reviews-note">Loading reviews…</p>
      ) : summary.count === 0 ? (
        <div className="pd-reviews-empty">
          <Stars value={0} size="size-6" />
          <p>No reviews yet</p>
          <p>Be the first to review this product after purchase.</p>
          {writeButton("Write a review")}
          {form}
        </div>
      ) : (
        <>
          <div className="pd-score">
            <div className="pd-score-big">
              <strong>{summary.average.toFixed(1)}</strong>
              <Stars value={summary.average} />
              <span>{summary.count} review{summary.count === 1 ? "" : "s"}</span>
            </div>
            <div className="pd-bars">
              {([5, 4, 3, 2, 1] as const).map((star) => (
                <div key={star} className="pd-bar">
                  <span>{star} ★</span>
                  <div><span style={{ width: `${(summary.stars[star] / maxCount) * 100}%` }} /></div>
                  <span>{summary.stars[star]}</span>
                </div>
              ))}
            </div>
          </div>
          {(writeButton("Write a review") || form) && <div className="mt-4">{writeButton("Write a review")}{form}</div>}
          <div>
            {list.data!.reviews.map((review) => (
              <article key={review._id} className="pd-review">
                <div className="pd-avatar" aria-hidden="true">{initials(review.authorName)}</div>
                <div className="min-w-0">
                  <div className="pd-review-meta">
                    <strong>{review.authorName}</strong><span>·</span><span>{reviewDate(review.createdAt)}</span><em>· Verified purchase</em>
                  </div>
                  <div className="mt-1"><Stars value={review.rating} size="size-3.5" /></div>
                  {review.comment && <p>{review.comment}</p>}
                </div>
              </article>
            ))}
          </div>
          {list.data!.pagination.page < list.data!.pagination.totalPages && (
            <button type="button" onClick={() => setPages((value) => value + 1)} disabled={list.loading} className="pd-more">
              {list.loading ? "Loading…" : "Show more reviews"}
            </button>
          )}
        </>
      )}
      {/* Signed in but hasn't received it: say why there's no button rather than hiding it silently. */}
      {ownReview && !canReview && !!summary?.count && <p className="pd-reviews-note">You can review this product once it has been delivered to you.</p>}
    </section>
  );
}
