import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, CalendarRange, Edit2, Plus, XCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { employeeService, shiftService } from '../services';
import type { Department, Role, Shift, ShiftType } from '../types/caregrid';
import { ALL_ROLES, canManageShifts } from '../utils/permissions';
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

const SHIFT_TYPES: ShiftType[] = ['Morning', 'Evening', 'Night', 'Corporate'];

export function ShiftsPage() {
  const { currentUser, dataVersion, addToast, refreshAll } = useApp();
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [employees, setEmployees] = useState<DisplayEmp[]>([]);
  const [loading, setLoading] = useState(true);

  const today = getTodayIST();
  const [deptFilter, setDeptFilter] = useState('');
  const [dateFilter, setDateFilter] = useState(today);
  const [scopeTab, setScopeTab] = useState<'day' | 'upcoming' | 'past'>('day');

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<Shift | null>(null);
  const [formDeptId, setFormDeptId] = useState('');
  const [formDate, setFormDate] = useState(today);
  const [formType, setFormType] = useState<ShiftType>('Morning');
  const [formRole, setFormRole] = useState<Role>('Nurse');
  const [formEmpId, setFormEmpId] = useState<string>('');
  const [formNotes, setFormNotes] = useState('');
  const [validationReasons, setValidationReasons] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // Cancel confirmation
  const [cancelTarget, setCancelTarget] = useState<Shift | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const canManage = currentUser ? canManageShifts(currentUser.role) : false;

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [allShifts, depts, emps] = await Promise.all([
          shiftService.list(),
          employeeService.listDepartments(),
          employeeService.listAllNamesForDisplay(),
        ]);
        if (!active) return;
        setShifts(allShifts);
        setDepartments(depts);
        setEmployees(emps);
        if (!formDeptId) {
          const defaultDept =
            currentUser?.role === 'Department Head'
              ? currentUser.departmentId
              : depts[0]?.id ?? '';
          setFormDeptId(defaultDept);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dataVersion, currentUser, formDeptId]);

  const deptMap = useMemo(
    () => new Map(departments.map((d) => [d.id, d.name])),
    [departments]
  );
  const empMap = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees]
  );

  // Run live conflict check whenever form fields change while open
  useEffect(() => {
    if (!formOpen || !formDeptId || !formDate) return;
    let active = true;
    (async () => {
      try {
        const res = await shiftService.previewValidation({
          departmentId: formDeptId,
          date: formDate,
          shiftType: formType,
          requiredRole: formRole,
          assignedEmployeeId: formEmpId || null,
          excludeShiftId: editingShift?.id,
        });
        if (active) setValidationReasons(res.reasons);
      } catch {
        // ignore
      }
    })();
    return () => {
      active = false;
    };
  }, [
    formOpen,
    formDeptId,
    formDate,
    formType,
    formRole,
    formEmpId,
    editingShift,
  ]);

  const filteredShifts = useMemo(() => {
    return shifts.filter((s) => {
      if (deptFilter && s.departmentId !== deptFilter) return false;
      if (scopeTab === 'day' && dateFilter && s.date !== dateFilter) {
        return false;
      }
      if (scopeTab === 'upcoming' && s.date < today) return false;
      if (scopeTab === 'past' && s.date >= today) return false;
      return true;
    });
  }, [shifts, deptFilter, dateFilter, scopeTab, today]);

  const openCreateForm = () => {
    setEditingShift(null);
    setFormDeptId(
      currentUser?.role === 'Department Head'
        ? currentUser.departmentId
        : departments[0]?.id ?? ''
    );
    setFormDate(dateFilter || today);
    setFormType('Morning');
    setFormRole('Nurse');
    setFormEmpId('');
    setFormNotes('');
    setValidationReasons([]);
    setFormOpen(true);
  };

  const openEditForm = (s: Shift) => {
    setEditingShift(s);
    setFormDeptId(s.departmentId);
    setFormDate(s.date);
    setFormType(s.shiftType);
    setFormRole(s.requiredRole);
    setFormEmpId(s.assignedEmployeeId ?? '');
    setFormNotes(s.notes ?? '');
    setValidationReasons([]);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingShift) {
        await shiftService.update(editingShift.id, {
          departmentId: formDeptId,
          date: formDate,
          shiftType: formType,
          requiredRole: formRole,
          assignedEmployeeId: formEmpId || null,
          notes: formNotes,
        });
        addToast({
          type: 'success',
          title: 'Shift updated',
          description: `Roster updated for ${formatISTDate(formDate)}.`,
        });
      } else {
        await shiftService.create({
          departmentId: formDeptId,
          date: formDate,
          shiftType: formType,
          requiredRole: formRole,
          assignedEmployeeId: formEmpId || null,
          notes: formNotes,
        });
        addToast({
          type: 'success',
          title: 'Shift created',
          description: `${formType} shift added on ${formatISTDate(formDate)}.`,
        });
      }
      setFormOpen(false);
      await refreshAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save shift.';
      setValidationReasons([msg]);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setSaving(true);
    try {
      await shiftService.cancel(cancelTarget.id, cancelReason);
      setCancelTarget(null);
      setCancelReason('');
      await refreshAll();
      addToast({
        type: 'info',
        title: 'Shift cancelled',
        description: 'Assigned staff member and dashboards have been updated.',
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Cancel failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Shift Schedule</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Morning (07:00–15:00), Evening (15:00–23:00), Night (23:00–07:00),
            and Corporate (09:00–17:00) shifts in Asia/Kolkata.
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap items-center gap-2.5 self-start">
            <Link
              to="/shifts/auto-schedule"
              className="inline-flex items-center gap-2 rounded-lg border border-teal-300 bg-teal-50 px-3.5 py-2.5 text-sm font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap"
            >
              <CalendarRange className="h-4 w-4" aria-hidden="true" />
              <span>Auto-Schedule (Draft)</span>
            </Link>
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Create Shift</span>
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setScopeTab('day')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              scopeTab === 'day'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            By Date
          </button>
          <button
            type="button"
            onClick={() => setScopeTab('upcoming')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              scopeTab === 'upcoming'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Upcoming
          </button>
          <button
            type="button"
            onClick={() => setScopeTab('past')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              scopeTab === 'past'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Past History
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {scopeTab === 'day' && (
            <div>
              <label htmlFor="shift-date-filter" className="sr-only">
                Filter by date
              </label>
              <input
                id="shift-date-filter"
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 px-3 text-xs tabular-nums"
              />
            </div>
          )}

          {currentUser?.role !== 'Department Head' && (
            <div>
              <label htmlFor="shift-dept-filter" className="sr-only">
                Filter by department
              </label>
              <select
                id="shift-dept-filter"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs"
              >
                <option value="">All departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Shift Form */}
      {formOpen && canManage && (
        <form
          onSubmit={handleSave}
          className="space-y-4 rounded-xl border border-teal-200 bg-white p-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <CalendarClock className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <span>{editingShift ? 'Edit Shift' : 'Create New Shift'}</span>
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              Close
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label
                htmlFor="shift-form-dept"
                className="block text-xs font-medium text-slate-700"
              >
                Department
              </label>
              <select
                id="shift-form-dept"
                disabled={currentUser?.role === 'Department Head'}
                value={formDeptId}
                onChange={(e) => setFormDeptId(e.target.value)}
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
                htmlFor="shift-form-date"
                className="block text-xs font-medium text-slate-700"
              >
                Date
              </label>
              <input
                id="shift-form-date"
                type="date"
                required
                value={formDate}
                onChange={(e) => setFormDate(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="shift-form-type"
                className="block text-xs font-medium text-slate-700"
              >
                Shift Window
              </label>
              <select
                id="shift-form-type"
                value={formType}
                onChange={(e) => setFormType(e.target.value as ShiftType)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                {SHIFT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}{' '}
                    {t === 'Morning'
                      ? '(07:00–15:00)'
                      : t === 'Evening'
                      ? '(15:00–23:00)'
                      : t === 'Night'
                      ? '(23:00–07:00)'
                      : '(09:00–17:00)'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="shift-form-role"
                className="block text-xs font-medium text-slate-700"
              >
                Required Role
              </label>
              <select
                id="shift-form-role"
                value={formRole}
                onChange={(e) => setFormRole(e.target.value as Role)}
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
                htmlFor="shift-form-emp"
                className="block text-xs font-medium text-slate-700"
              >
                Assigned Employee
              </label>
              <select
                id="shift-form-emp"
                value={formEmpId}
                onChange={(e) => setFormEmpId(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="">Leave Uncovered (Open slot)</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.employeeId} — {emp.fullName} ({emp.role},{' '}
                    {deptMap.get(emp.departmentId)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="shift-form-notes"
                className="block text-xs font-medium text-slate-700"
              >
                Notes
              </label>
              <input
                id="shift-form-notes"
                type="text"
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                placeholder="Optional handover note"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>

          {validationReasons.length > 0 && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800"
            >
              <p className="font-semibold">
                Shift rule check blocked this assignment:
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {validationReasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || validationReasons.length > 0}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              {saving
                ? 'Saving…'
                : editingShift
                ? 'Update Shift'
                : 'Save Shift'}
            </button>
          </div>
        </form>
      )}

      {/* Shifts Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading shifts…
          </div>
        ) : filteredShifts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No shifts found for the selected filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Date &amp; Window</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Required Role</th>
                  <th className="px-4 py-3">Assigned Staff</th>
                  <th className="px-4 py-3">Status</th>
                  {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredShifts.map((s) => {
                  const emp = s.assignedEmployeeId
                    ? empMap.get(s.assignedEmployeeId)
                    : null;
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900 tabular-nums">
                          {formatISTDate(s.date)} · {s.shiftType}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {formatISTTime(s.startTime)} –{' '}
                          {formatISTTime(s.endTime)}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-800">
                        {deptMap.get(s.departmentId)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {s.requiredRole}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {emp ? (
                          <div>
                            <p className="font-semibold text-slate-900">
                              {emp.fullName}
                            </p>
                            <p className="font-mono text-slate-500">
                              {emp.employeeId}
                            </p>
                            {s.notes && (
                              <p className="mt-0.5 max-w-xs text-[11px] text-slate-500">
                                {s.notes}
                              </p>
                            )}
                          </div>
                        ) : (
                          <div>
                            <span className="font-semibold text-rose-700">
                              Uncovered
                            </span>
                            {s.notes && (
                              <p className="mt-0.5 max-w-xs text-[11px] text-rose-700">
                                {s.notes}
                              </p>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge label={s.status} />
                      </td>
                      {canManage && (
                        <td className="px-4 py-3 text-right">
                          {s.status !== 'Cancelled' && (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openEditForm(s)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Edit2 className="h-3 w-3" aria-hidden="true" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setCancelTarget(s)}
                                className="inline-flex items-center gap-1 rounded border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                              >
                                <XCircle className="h-3 w-3" aria-hidden="true" />
                                <span>Cancel</span>
                              </button>
                            </div>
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
        open={cancelTarget !== null}
        title="Cancel this shift?"
        description={`Cancelling ${cancelTarget?.shiftType} shift on ${
          cancelTarget ? formatISTDate(cancelTarget.date) : ''
        } notifies the assigned employee and updates dashboard counts.`}
        confirmLabel="Confirm Cancel"
        tone="danger"
        busy={saving}
        onConfirm={() => void handleConfirmCancel()}
        onCancel={() => setCancelTarget(null)}
      >
        <label
          htmlFor="cancel-shift-reason"
          className="block text-xs font-medium text-slate-700"
        >
          Cancellation reason (optional)
        </label>
        <input
          id="cancel-shift-reason"
          type="text"
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          placeholder="e.g. Ward bed schedule adjusted"
          className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-sm"
        />
      </ConfirmDialog>
    </div>
  );
}
