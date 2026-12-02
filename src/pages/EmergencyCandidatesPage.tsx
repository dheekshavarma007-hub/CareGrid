import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, UserCheck, XCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { emergencyService, employeeService } from '../services';
import type {
  CoverageCandidate,
  Department,
  EmergencyRequest,
} from '../types/caregrid';
import { canManageEmergency } from '../utils/permissions';
import { formatISTDate, formatISTTime } from '../utils/time';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';

export function EmergencyCandidatesPage() {
  const { id } = useParams<{ id: string }>();
  const { currentUser, dataVersion, addToast, refreshAll } = useApp();
  const [request, setRequest] = useState<EmergencyRequest | null>(null);
  const [candidates, setCandidates] = useState<CoverageCandidate[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [confirmCandidate, setConfirmCandidate] =
    useState<CoverageCandidate | null>(null);
  const [confirming, setConfirming] = useState(false);

  const canConfirm = currentUser ? canManageEmergency(currentUser.role) : false;

  useEffect(() => {
    let active = true;
    (async () => {
      if (!id) return;
      try {
        const [req, cands, depts] = await Promise.all([
          emergencyService.getById(id),
          emergencyService.getCandidates(id),
          employeeService.listDepartments(),
        ]);
        if (!active) return;
        setRequest(req);
        setCandidates(cands);
        setDepartments(depts);
        setError(null);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load replacement candidates.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [id, dataVersion]);

  const deptName =
    departments.find((d) => d.id === request?.departmentId)?.name ??
    'Department';

  const handleConfirmReplacement = async () => {
    if (!request || !confirmCandidate) return;
    setConfirming(true);
    try {
      await emergencyService.confirmReplacement(
        request.id,
        confirmCandidate.employee.id
      );
      setConfirmCandidate(null);
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Replacement confirmed',
        description: `${confirmCandidate.employee.fullName} assigned. Schedule, notifications, and audit log updated.`,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Assignment failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setConfirming(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Evaluating eligible replacement candidates…
      </div>
    );
  }

  if (error || !request) {
    return (
      <div className="space-y-4">
        <Link
          to="/emergency"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Emergency Staffing</span>
        </Link>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {error ?? 'Request not found.'}
        </div>
      </div>
    );
  }

  const eligible = candidates.filter((c) => c.eligible);
  const ineligible = candidates.filter((c) => !c.eligible);

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/emergency"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Emergency Staffing</span>
        </Link>

        <div className="mt-2 flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <div className="flex items-center gap-2">
              <StatusBadge label={request.status} />
              <h1 className="text-xl font-bold text-slate-900">
                Candidates for {deptName} · {request.requiredRole}
              </h1>
            </div>
            <p className="mt-1 text-sm text-slate-600 tabular-nums">
              {formatISTDate(request.date)} ({formatISTTime(request.startTime)}–
              {formatISTTime(request.endTime)}) · Reason: {request.reason}
            </p>
          </div>
          <div className="text-right text-xs text-slate-500">
            <p className="font-semibold text-emerald-700 tabular-nums">
              {eligible.length} Eligible
            </p>
            <p className="tabular-nums">{ineligible.length} Ineligible</p>
          </div>
        </div>
      </div>

      {/* Eligible Ranked Candidates */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Eligible Candidates (Ranked Best First)
        </h2>
        {eligible.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            No candidates passed all eligibility checks for this shift window.
          </div>
        ) : (
          eligible.map((c, idx) => (
            <div
              key={c.employee.id}
              className="rounded-xl border border-emerald-200 bg-white p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-teal-700">
                      #{idx + 1}
                    </span>
                    <h3 className="text-base font-bold text-slate-900">
                      {c.employee.fullName} ({c.employee.employeeId})
                    </h3>
                    <StatusBadge label="Eligible" />
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {c.reasonSummary}
                  </p>
                </div>

                {canConfirm && request.status === 'Open' && (
                  <button
                    type="button"
                    onClick={() => setConfirmCandidate(c)}
                    className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                  >
                    <UserCheck className="h-4 w-4" aria-hidden="true" />
                    <span>Confirm Replacement</span>
                  </button>
                )}
              </div>

              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {c.checks.map((chk) => (
                  <div
                    key={chk.label}
                    className="flex items-start gap-1.5 rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2 text-xs"
                  >
                    <CheckCircle2
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-semibold text-slate-800">
                        {chk.label}: PASS
                      </p>
                      <p className="text-[11px] text-slate-500">{chk.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </section>

      {/* Ineligible Candidates with exact failed checks */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">
          Ineligible Staff (Exact Failed Checks)
        </h2>
        <div className="space-y-3">
          {ineligible.map((c) => (
            <div
              key={c.employee.id}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">
                    {c.employee.fullName} ({c.employee.employeeId})
                  </span>
                  <span className="text-xs text-slate-500">
                    {c.departmentName} · {c.employee.role}
                  </span>
                </div>
                <StatusBadge label="Ineligible" />
              </div>

              <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {c.checks.map((chk) => (
                  <div
                    key={chk.label}
                    className={`flex items-start gap-1.5 rounded-lg border px-2.5 py-2 text-xs ${
                      chk.passed
                        ? 'border-slate-100 bg-slate-50'
                        : 'border-rose-200 bg-rose-50/70'
                    }`}
                  >
                    {chk.passed ? (
                      <CheckCircle2
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600"
                        aria-hidden="true"
                      />
                    ) : (
                      <XCircle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600"
                        aria-hidden="true"
                      />
                    )}
                    <div>
                      <p
                        className={`font-semibold ${
                          chk.passed ? 'text-slate-700' : 'text-rose-800'
                        }`}
                      >
                        {chk.label}: {chk.passed ? 'PASS' : 'FAIL'}
                      </p>
                      <p className="text-[11px] text-slate-600">{chk.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={confirmCandidate !== null}
        title="Confirm Emergency Replacement?"
        description={`Assign ${confirmCandidate?.employee.fullName} (${confirmCandidate?.employee.employeeId}) to cover ${deptName} (${request.requiredRole}) on ${formatISTDate(
          request.date
        )}? This updates the shift schedule, marks the request Filled, and notifies the replacement.`}
        confirmLabel="Confirm Assignment"
        busy={confirming}
        onConfirm={() => void handleConfirmReplacement()}
        onCancel={() => setConfirmCandidate(null)}
      />
    </div>
  );
}
