import { useEffect, useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { attendanceService, employeeService } from '../services';
import type {
  AttendanceException,
  Department,
  Role,
} from '../types/caregrid';
import { canResolveExceptions } from '../utils/permissions';
import { formatISTDate, formatISTTime } from '../utils/time';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';

type DisplayEmp = {
  id: string;
  employeeId: string;
  fullName: string;
  role: Role;
  departmentId: string;
};

export function AttendanceExceptionsPage() {
  const { currentUser, dataVersion, addToast, refreshAll } = useApp();
  const [exceptions, setExceptions] = useState<AttendanceException[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [employees, setEmployees] = useState<DisplayEmp[]>([]);
  const [loading, setLoading] = useState(true);

  const [target, setTarget] = useState<{
    exc: AttendanceException;
    decision: 'Approved by Exception' | 'Rejected';
  } | null>(null);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);

  const canResolve = currentUser
    ? canResolveExceptions(currentUser.role)
    : false;

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [excs, depts, emps] = await Promise.all([
          attendanceService.listExceptions(),
          employeeService.listDepartments(),
          employeeService.listAllNamesForDisplay(),
        ]);
        if (!active) return;
        setExceptions(excs);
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

  const handleConfirm = async () => {
    if (!target) return;
    setSaving(true);
    try {
      await attendanceService.resolveException({
        exceptionId: target.exc.id,
        decision: target.decision,
        comment,
      });
      setTarget(null);
      setComment('');
      await refreshAll();
      addToast({
        type: 'success',
        title: `Marked ${target.decision}`,
        description:
          'Original failed evidence preserved; employee has been notified.',
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Failed to resolve exception',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Attendance Exceptions
        </h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Review failed QR/GPS scans. Original verification evidence is always
          retained; approved exceptions are marked &ldquo;Approved by
          Exception&rdquo;, never &ldquo;Verified&rdquo;.
        </p>
      </div>

      <div className="space-y-3">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Loading exceptions…
          </div>
        ) : exceptions.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            No attendance exceptions found.
          </div>
        ) : (
          exceptions.map((exc) => {
            const emp = empMap.get(exc.employeeId);
            return (
              <div
                key={exc.id}
                className="rounded-xl border border-slate-200 bg-white p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-semibold text-slate-900">
                        {emp?.fullName ?? exc.employeeId} ({emp?.employeeId})
                      </h2>
                      <StatusBadge label={exc.status} />
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      {deptMap.get(exc.departmentId)} · {formatISTDate(exc.date)}{' '}
                      · Requested {formatISTTime(exc.requestedAt)}
                    </p>
                  </div>

                  {canResolve && exc.status === 'Pending Review' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setComment('');
                          setTarget({
                            exc,
                            decision: 'Approved by Exception',
                          });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Approve Exception</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setComment('');
                          setTarget({ exc, decision: 'Rejected' });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reject</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                    <p className="font-semibold text-slate-700">
                      Preserved Scan Evidence
                    </p>
                    <p className="mt-1 text-slate-600">
                      QR: {exc.qrPassed ? 'Passed' : 'Failed'} ({exc.qrReason})
                    </p>
                    <p className="mt-0.5 text-slate-600">
                      GPS: {exc.gpsPassed ? 'Passed' : 'Failed'} ({exc.gpsReason}
                      ) · Source: {exc.gpsSource}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                    <p className="font-semibold text-slate-700">
                      Employee Explanation
                    </p>
                    <p className="mt-1 text-slate-700">{exc.reason}</p>
                    {exc.reviewComment && (
                      <p className="mt-1.5 font-medium text-teal-800">
                        Manager comment: {exc.reviewComment}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      <ConfirmDialog
        open={target !== null}
        title={
          target?.decision === 'Approved by Exception'
            ? 'Approve by Exception?'
            : 'Reject Exception Request?'
        }
        description={
          target?.decision === 'Approved by Exception'
            ? 'Original failed verification evidence will be preserved and the record status will become "Approved by Exception".'
            : 'The attendance record will be marked Rejected and the employee will be notified.'
        }
        confirmLabel={
          target?.decision === 'Approved by Exception'
            ? 'Approve Exception'
            : 'Reject'
        }
        tone={target?.decision === 'Rejected' ? 'danger' : 'primary'}
        busy={saving}
        onConfirm={() => void handleConfirm()}
        onCancel={() => setTarget(null)}
      >
        <label
          htmlFor="exc-review-comment"
          className="block text-xs font-medium text-slate-700"
        >
          Review comment
        </label>
        <input
          id="exc-review-comment"
          type="text"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Optional note for audit log"
          className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
        />
      </ConfirmDialog>
    </div>
  );
}
