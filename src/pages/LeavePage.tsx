import React, { useEffect, useMemo, useState } from 'react';
import { Check, FileText, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { employeeService, leaveService } from '../services';
import type {
  CoverageCandidate,
  Department,
  LeaveRequest,
  LeaveType,
  Role,
  Shift,
} from '../types/caregrid';
import { canReviewLeave } from '../utils/permissions';
import { formatISTDate, formatISTTime, getTodayIST } from '../utils/time';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';

type DisplayEmp = {
  id: string;
  employeeId: string;
  fullName: string;
  role: Role;
  departmentId: string;
};

export function LeavePage() {
  const { currentUser, dataVersion, addToast, refreshAll } = useApp();
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [employees, setEmployees] = useState<DisplayEmp[]>([]);
  const [loading, setLoading] = useState(true);

  const today = getTodayIST();
  const [leaveType, setLeaveType] = useState<LeaveType>('Planned Leave');
  const [urgent, setUrgent] = useState(false);
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Manager review state
  const [reviewingLeave, setReviewingLeave] = useState<LeaveRequest | null>(null);
  const [impact, setImpact] = useState<{
    affectedShifts: Shift[];
    departmentScheduledCount: number;
    candidatesByShift: Record<string, CoverageCandidate[]>;
  } | null>(null);
  const [selectedReplacements, setSelectedReplacements] = useState<
    Record<string, string>
  >({});
  const [reviewComment, setReviewComment] = useState('');
  const [confirmAction, setConfirmAction] = useState<'Approved' | 'Rejected' | null>(
    null
  );

  const canReview = currentUser ? canReviewLeave(currentUser.role) : false;

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [lv, depts, emps] = await Promise.all([
          leaveService.list(),
          employeeService.listDepartments(),
          employeeService.listAllNamesForDisplay(),
        ]);
        if (!active) return;
        setLeaves(lv);
        setDepartments(depts);
        setEmployees(emps);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dataVersion]);

  const deptMap = useMemo(
    () => new Map(departments.map((d) => [d.id, d.name])),
    [departments]
  );
  const empMap = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees]
  );

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitting(true);
    try {
      await leaveService.submit({
        leaveType,
        urgent: leaveType === 'Sick Leave' ? urgent : false,
        startDate,
        endDate,
        reason,
      });
      setReason('');
      setUrgent(false);
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Request submitted',
        description: 'Duty Manager and your Department Head have been notified.',
      });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to submit request.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openReviewPanel = async (leave: LeaveRequest) => {
    setReviewingLeave(leave);
    setSelectedReplacements({});
    setReviewComment('');
    try {
      const imp = await leaveService.getReviewImpact(leave.id);
      setImpact(imp);
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Unable to load leave impact',
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const handleConfirmReview = async () => {
    if (!reviewingLeave || !confirmAction) return;
    setSubmitting(true);
    try {
      await leaveService.review({
        leaveId: reviewingLeave.id,
        decision: confirmAction,
        comment: reviewComment,
        replacements:
          confirmAction === 'Approved' ? selectedReplacements : undefined,
      });
      setConfirmAction(null);
      setReviewingLeave(null);
      setImpact(null);
      await refreshAll();
      addToast({
        type: 'success',
        title: `Leave ${confirmAction.toLowerCase()}`,
        description: 'Schedule, notifications, and audit log updated.',
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Review failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Leave &amp; Sick Reporting
        </h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Submit planned leave or urgent same-day sick reports. Sick-leave
          reason text is visible only to the employee, Duty Manager, and
          Department Head.
        </p>
      </div>

      {/* Submit Leave / Sick Report Form */}
      <form
        onSubmit={handleSubmitLeave}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <FileText className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>Submit Leave or Same-Day Sick Report</span>
        </h2>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="leave-type"
              className="block text-xs font-medium text-slate-700"
            >
              Type
            </label>
            <select
              id="leave-type"
              value={leaveType}
              onChange={(e) => {
                const val = e.target.value as LeaveType;
                setLeaveType(val);
                if (val === 'Sick Leave') {
                  setStartDate(today);
                  setEndDate(today);
                  setUrgent(true);
                } else {
                  setUrgent(false);
                }
              }}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              <option value="Planned Leave">Planned Leave</option>
              <option value="Sick Leave">Sick Leave (Same-day / Medical)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="leave-start"
              className="block text-xs font-medium text-slate-700"
            >
              Start Date
            </label>
            <input
              id="leave-start"
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="leave-end"
              className="block text-xs font-medium text-slate-700"
            >
              End Date
            </label>
            <input
              id="leave-end"
              type="date"
              required
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
          </div>

          <div className="flex items-end pb-2">
            {leaveType === 'Sick Leave' && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-rose-800">
                <input
                  type="checkbox"
                  checked={urgent}
                  onChange={(e) => setUrgent(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-rose-600"
                />
                <span>Mark as Urgent (same-day coverage)</span>
              </label>
            )}
          </div>

          <div className="sm:col-span-2 lg:col-span-4">
            <label
              htmlFor="leave-reason"
              className="block text-xs font-medium text-slate-700"
            >
              Reason *
            </label>
            <textarea
              id="leave-reason"
              rows={2}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Provide details for manager review…"
              className="mt-1 w-full rounded-lg border border-slate-300 p-3 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        {submitError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            {submitError}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            {submitting ? 'Submitting…' : 'Submit Request'}
          </button>
        </div>
      </form>

      {/* Manager Review Impact & Replacement Drawer/Card */}
      {reviewingLeave && impact && (
        <section className="space-y-4 rounded-xl border border-teal-300 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Review Request:{' '}
                {empMap.get(reviewingLeave.employeeId)?.fullName} (
                {deptMap.get(reviewingLeave.departmentId)})
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {reviewingLeave.leaveType} ·{' '}
                {formatISTDate(reviewingLeave.startDate)} to{' '}
                {formatISTDate(reviewingLeave.endDate)} · Reason:{' '}
                {reviewingLeave.reason}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setReviewingLeave(null);
                setImpact(null);
              }}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            Department staffing impact:{' '}
            <span className="font-semibold tabular-nums">
              {impact.affectedShifts.length}
            </span>{' '}
            shift(s) held by this employee during the leave window (out of{' '}
            <span className="font-semibold tabular-nums">
              {impact.departmentScheduledCount}
            </span>{' '}
            scheduled shifts in {deptMap.get(reviewingLeave.departmentId)}).
            Approving leave never changes shifts silently — confirm a replacement
            below only if you want to update the schedule now.
          </div>

          {impact.affectedShifts.map((shift) => {
            const candidates = impact.candidatesByShift[shift.id] ?? [];
            const eligible = candidates.filter((c) => c.eligible);
            return (
              <div
                key={shift.id}
                className="space-y-2 rounded-lg border border-slate-200 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-900 tabular-nums">
                    Affected Shift: {formatISTDate(shift.date)} ·{' '}
                    {shift.shiftType} ({formatISTTime(shift.startTime)}–
                    {formatISTTime(shift.endTime)})
                  </p>
                  <span className="text-xs text-slate-500">
                    {eligible.length} eligible replacement(s)
                  </span>
                </div>

                <div>
                  <label
                    htmlFor={`rep-${shift.id}`}
                    className="block text-xs font-medium text-slate-700"
                  >
                    Optional: confirm replacement for this shift
                  </label>
                  <select
                    id={`rep-${shift.id}`}
                    value={selectedReplacements[shift.id] ?? ''}
                    onChange={(e) =>
                      setSelectedReplacements((prev) => ({
                        ...prev,
                        [shift.id]: e.target.value,
                      }))
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                  >
                    <option value="">
                      Do not assign replacement yet (leave shift unchanged)
                    </option>
                    {eligible.map((c) => (
                      <option key={c.employee.id} value={c.employee.id}>
                        {c.employee.fullName} ({c.employee.employeeId}) —{' '}
                        {c.reasonSummary}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })}

          <div>
            <label
              htmlFor="leave-review-comment"
              className="block text-xs font-medium text-slate-700"
            >
              Manager comment
            </label>
            <input
              id="leave-review-comment"
              type="text"
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Decision note for employee and audit log"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => setConfirmAction('Rejected')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reject Leave</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmAction('Approved')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Approve Leave</span>
            </button>
          </div>
        </section>
      )}

      {/* Leave List */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading leave requests…
          </div>
        ) : leaves.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No leave requests found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Dates</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Status</th>
                  {canReview && (
                    <th className="px-4 py-3 text-right">Action</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leaves.map((l) => {
                  const emp = empMap.get(l.employeeId);
                  return (
                    <tr key={l.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">
                          {emp?.fullName ?? l.employeeId}
                        </p>
                        <p className="text-xs text-slate-500">
                          {deptMap.get(l.departmentId)}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-medium text-slate-800">
                            {l.leaveType}
                          </span>
                          {l.urgent && <StatusBadge label="Urgent" />}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 tabular-nums">
                        {formatISTDate(l.startDate)} –{' '}
                        {formatISTDate(l.endDate)}
                      </td>
                      <td className="max-w-xs px-4 py-3 text-xs text-slate-600">
                        {l.reason}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge label={l.status} />
                      </td>
                      {canReview && (
                        <td className="px-4 py-3 text-right">
                          {l.status === 'Pending' ? (
                            <button
                              type="button"
                              onClick={() => void openReviewPanel(l)}
                              className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                            >
                              Review
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">
                              Reviewed
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction === 'Approved'
            ? 'Confirm Leave Approval?'
            : 'Confirm Leave Rejection?'
        }
        description={
          confirmAction === 'Approved'
            ? 'Approving updates the leave record and assigns any replacement you explicitly selected above.'
            : 'Rejecting notifies the employee and records your comment in the audit log.'
        }
        confirmLabel={confirmAction === 'Approved' ? 'Approve' : 'Reject'}
        tone={confirmAction === 'Rejected' ? 'danger' : 'primary'}
        busy={submitting}
        onConfirm={() => void handleConfirmReview()}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
