import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Plus, ShieldAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { emergencyService, employeeService } from '../services';
import type {
  Department,
  EmergencyRequest,
  Role,
  ShiftType,
} from '../types/caregrid';
import { ALL_ROLES, canManageEmergency } from '../utils/permissions';
import { addDaysIST, formatISTDate, formatISTTime, getTodayIST } from '../utils/time';
import { StatusBadge } from '../components/StatusBadge';

type DisplayEmp = {
  id: string;
  employeeId: string;
  fullName: string;
  role: Role;
  departmentId: string;
};

export function EmergencyPage() {
  const { currentUser, dataVersion, addToast, refreshAll } = useApp();
  const [requests, setRequests] = useState<EmergencyRequest[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [employees, setEmployees] = useState<DisplayEmp[]>([]);
  const [loading, setLoading] = useState(true);

  const [showCreate, setShowCreate] = useState(false);
  const [deptId, setDeptId] = useState('');
  const [requiredRole, setRequiredRole] = useState<Role>('Nurse');
  const [specialty, setSpecialty] = useState('');
  const [date, setDate] = useState(addDaysIST(getTodayIST(), 1));
  const [shiftType, setShiftType] = useState<ShiftType>('Morning');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const canCreate = currentUser ? canManageEmergency(currentUser.role) : false;

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [reqs, depts, emps] = await Promise.all([
          emergencyService.list(),
          employeeService.listDepartments(),
          employeeService.listAllNamesForDisplay(),
        ]);
        if (!active) return;
        setRequests(reqs);
        setDepartments(depts);
        setEmployees(emps);
        if (!deptId) {
          setDeptId(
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
  }, [dataVersion, currentUser, deptId]);

  const deptMap = useMemo(
    () => new Map(departments.map((d) => [d.id, d.name])),
    [departments]
  );
  const empMap = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees]
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await emergencyService.create({
        departmentId: deptId,
        requiredRole,
        requiredSpecialty: specialty,
        date,
        shiftType,
        reason,
      });
      setReason('');
      setSpecialty('');
      setShowCreate(false);
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Emergency request opened',
        description: 'Open Candidates view to review and confirm a replacement.',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Emergency Staff Replacement
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            CareGrid evaluates and ranks eligible candidates with plain-language
            reasons. Assignments occur only when an authorised manager confirms.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap self-start"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{showCreate ? 'Close Form' : 'New Coverage Request'}</span>
          </button>
        )}
      </div>

      {showCreate && canCreate && (
        <form
          onSubmit={handleCreate}
          className="space-y-4 rounded-xl border border-teal-200 bg-white p-5"
        >
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <ShieldAlert className="h-4 w-4 text-rose-600" aria-hidden="true" />
            <span>Create Emergency Coverage Request</span>
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label
                htmlFor="em-dept"
                className="block text-xs font-medium text-slate-700"
              >
                Department
              </label>
              <select
                id="em-dept"
                disabled={currentUser?.role === 'Department Head'}
                value={deptId}
                onChange={(e) => setDeptId(e.target.value)}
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
                htmlFor="em-role"
                className="block text-xs font-medium text-slate-700"
              >
                Required Role
              </label>
              <select
                id="em-role"
                value={requiredRole}
                onChange={(e) => setRequiredRole(e.target.value as Role)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="em-spec"
                className="block text-xs font-medium text-slate-700"
              >
                Required Specialty (optional)
              </label>
              <input
                id="em-spec"
                type="text"
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                placeholder="e.g. Emergency Care"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="em-date"
                className="block text-xs font-medium text-slate-700"
              >
                Date
              </label>
              <input
                id="em-date"
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label
                htmlFor="em-window"
                className="block text-xs font-medium text-slate-700"
              >
                Time Window
              </label>
              <select
                id="em-window"
                value={shiftType}
                onChange={(e) => setShiftType(e.target.value as ShiftType)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="Morning">Morning (07:00–15:00)</option>
                <option value="Evening">Evening (15:00–23:00)</option>
                <option value="Night">Night (23:00–07:00)</option>
                <option value="Corporate">Corporate (09:00–17:00)</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="em-reason"
                className="block text-xs font-medium text-slate-700"
              >
                Reason *
              </label>
              <input
                id="em-reason"
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Sudden sick leave"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          {error && (
            <p className="text-xs font-medium text-rose-700">{error}</p>
          )}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {submitting ? 'Creating…' : 'Open Emergency Request'}
            </button>
          </div>
        </form>
      )}

      {/* Request Cards */}
      <div className="space-y-3">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Loading emergency requests…
          </div>
        ) : requests.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            No emergency staffing requests found.
          </div>
        ) : (
          requests.map((req) => {
            const filledBy = req.filledByEmployeeId
              ? empMap.get(req.filledByEmployeeId)
              : null;
            return (
              <div
                key={req.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge label={req.status} />
                    <h2 className="text-base font-semibold text-slate-900">
                      {deptMap.get(req.departmentId)} · {req.requiredRole}
                    </h2>
                    {req.requiredSpecialty && (
                      <span className="text-xs text-slate-500">
                        ({req.requiredSpecialty})
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-600 tabular-nums">
                    {formatISTDate(req.date)} · {formatISTTime(req.startTime)} –{' '}
                    {formatISTTime(req.endTime)} · Reason: {req.reason}
                  </p>
                  {filledBy && (
                    <p className="mt-1 text-xs font-semibold text-emerald-700">
                      Confirmed replacement: {filledBy.fullName} (
                      {filledBy.employeeId})
                    </p>
                  )}
                </div>

                <Link
                  to={`/emergency/${req.id}/candidates`}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap self-start sm:self-center"
                >
                  <span>
                    {req.status === 'Open'
                      ? 'Review Candidates'
                      : 'View Evaluation'}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
