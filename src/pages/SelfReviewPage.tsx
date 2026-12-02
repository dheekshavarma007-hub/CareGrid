import React, { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { reviewAndFeedbackService } from '../services';
import type { SelfReview } from '../types/caregrid';
import { formatISTDate, getTodayIST } from '../utils/time';

export function SelfReviewPage() {
  const { dataVersion, addToast, refreshAll } = useApp();
  const [reviews, setReviews] = useState<SelfReview[]>([]);
  const [loading, setLoading] = useState(true);

  const [rating, setRating] = useState<1 | 2 | 3 | 4 | 5>(5);
  const [date, setDate] = useState(getTodayIST());
  const [comments, setComments] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const list = await reviewAndFeedbackService.listSelfReviews();
        if (active) setReviews(list);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dataVersion]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await reviewAndFeedbackService.submitSelfReview({
        rating,
        comments,
        date,
      });
      setComments('');
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Self-review saved',
        description: 'Your personal reflection has been recorded.',
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Staff Self-Review</h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Private shift reflections and self-assessments (visible only to you).
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="sr-rating"
              className="block text-xs font-medium text-slate-700"
            >
              Shift Rating (1–5)
            </label>
            <select
              id="sr-rating"
              value={rating}
              onChange={(e) =>
                setRating(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)
              }
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value={5}>5 — Excellent</option>
              <option value={4}>4 — Good</option>
              <option value={3}>3 — Steady</option>
              <option value={2}>2 — Challenging</option>
              <option value={1}>1 — Strained</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="sr-date"
              className="block text-xs font-medium text-slate-700"
            >
              Date
            </label>
            <input
              id="sr-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="sr-comments"
            className="block text-xs font-medium text-slate-700"
          >
            Comments *
          </label>
          <textarea
            id="sr-comments"
            rows={3}
            required
            value={comments}
            onChange={(e) => setComments(e.target.value)}
            placeholder="Reflect on workflow, handovers, or support needed…"
            className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {submitting ? 'Saving…' : 'Save Self-Review'}
          </button>
        </div>
      </form>

      <div className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">My History</h2>
        {loading ? (
          <p className="text-sm text-slate-500">Loading history…</p>
        ) : reviews.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
            No self-reviews logged yet.
          </div>
        ) : (
          reviews.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 text-sm font-bold text-amber-600 tabular-nums">
                  <Star className="h-4 w-4 fill-amber-500 text-amber-500" aria-hidden="true" />
                  <span>{r.rating} / 5</span>
                </span>
                <span className="text-xs text-slate-500 tabular-nums">
                  {formatISTDate(r.date)}
                </span>
              </div>
              <p className="mt-2 text-sm text-slate-700">{r.comments}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
