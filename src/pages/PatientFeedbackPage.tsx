import React, { useEffect, useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { employeeService, reviewAndFeedbackService } from '../services';
import type { Department, PatientFeedback } from '../types/caregrid';
import { formatISTDate, getTodayIST } from '../utils/time';

export function PatientFeedbackPage() {
  const { currentUser, dataVersion, addToast, refreshAll } = useApp();
  const [feedback, setFeedback] = useState<PatientFeedback[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [deptFilter, setDeptFilter] = useState('');

  const [newDeptId, setNewDeptId] = useState('');
  const [rating, setRating] = useState<1 | 2 | 3 | 4 | 5>(5);
  const [date, setDate] = useState(getTodayIST());
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [fb, depts] = await Promise.all([
          reviewAndFeedbackService.listPatientFeedback(),
          employeeService.listDepartments(),
        ]);
        if (!active) return;
        setFeedback(fb);
        setDepartments(depts);
        if (!newDeptId) {
          setNewDeptId(
            currentUser?.role === 'Department Head'
              ? currentUser.departmentId
              : depts[0]?.id ?? ''
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dataVersion, currentUser, newDeptId]);

  const deptMap = useMemo(
    () => new Map(departments.map((d) => [d.id, d.name])),
    [departments]
  );

  const filtered = useMemo(
    () =>
      feedback.filter((f) => !deptFilter || f.departmentId === deptFilter),
    [feedback, deptFilter]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await reviewAndFeedbackService.submitPatientFeedback({
        departmentId: newDeptId,
        rating,
        comment,
        date,
      });
      setComment('');
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Feedback logged',
        description: 'Department feedback added without patient identifiers.',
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Department Patient Feedback
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Anonymised synthetic experience notes by department (no patient
            names or identifying details).
          </p>
        </div>

        <div>
          <label htmlFor="pf-filter-dept" className="sr-only">
            Filter by department
          </label>
          <select
            id="pf-filter-dept"
            disabled={currentUser?.role === 'Department Head'}
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs disabled:bg-slate-50"
          >
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <h2 className="text-base font-semibold text-slate-900">
          Log Anonymised Experience Entry
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="pf-dept"
              className="block text-xs font-medium text-slate-700"
            >
              Department
            </label>
            <select
              id="pf-dept"
              disabled={currentUser?.role === 'Department Head'}
              value={newDeptId}
              onChange={(e) => setNewDeptId(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-50"
            >
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="pf-rating"
              className="block text-xs font-medium text-slate-700"
            >
              Rating
            </label>
            <select
              id="pf-rating"
              value={rating}
              onChange={(e) =>
                setRating(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)
              }
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value={5}>5 / 5</option>
              <option value={4}>4 / 5</option>
              <option value={3}>3 / 5</option>
              <option value={2}>2 / 5</option>
              <option value={1}>1 / 5</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="pf-date"
              className="block text-xs font-medium text-slate-700"
            >
              Date
            </label>
            <input
              id="pf-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
          </div>
          <div className="sm:col-span-3">
            <label
              htmlFor="pf-comment"
              className="block text-xs font-medium text-slate-700"
            >
              Feedback Summary (do not enter patient names or identifiers) *
            </label>
            <input
              id="pf-comment"
              type="text"
              required
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="e.g. Triage waiting area communication was clear."
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {submitting ? 'Saving…' : 'Add Entry'}
          </button>
        </div>
      </form>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {loading ? (
          <p className="text-sm text-slate-500">Loading feedback…</p>
        ) : filtered.length === 0 ? (
          <p className="text-sm text-slate-500">No feedback entries found.</p>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-teal-800">
                  {deptMap.get(item.departmentId) ?? 'Department'}
                </span>
                <span className="flex items-center gap-1 text-xs font-bold text-amber-600 tabular-nums">
                  <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" aria-hidden="true" />
                  <span>{item.rating}/5</span>
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-700">
                {item.comment}
              </p>
              <p className="mt-2 text-[11px] text-slate-400 tabular-nums">
                {formatISTDate(item.date)}
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
