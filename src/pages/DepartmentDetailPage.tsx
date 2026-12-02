import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Save } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  attendanceService,
  employeeService,
  shiftService,
} from '../services';
import type {
  AttendanceRecord,
  Department,
  Employee,
  Shift,
} from '../types/caregrid';
import { canEditDepartments } from '../utils/permissions';
import { formatISTTime, getTodayIST } from '../utils/time';
import { StatusBadge } from '../components/StatusBadge';

export function DepartmentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { currentUser, dataVersion, addToast, refreshAll } = useApp();
  const [department, setDepartment] = useState<Department | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [todayShifts, setTodayShifts] = useState<Shift[]>([]);
  const [todayAttendance, setTodayAttendance] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editMode, setEditMode] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const today = getTodayIST();
  const isAdmin = currentUser ? canEditDepartments(currentUser.role) : false;

  useEffect(() => {
    let active = true;
    (async () => {
      if (!id) return;
      try {
        const [dept, emps, shifts, att] = await Promise.all([
          employeeService.getDepartmentById(id),
          employeeService.list(),
          shiftService.list({ departmentId: id, date: today }),
          attendanceService.listRecords({ departmentId: id, date: today }),
        ]);
        if (!active) return;
        setDepartment(dept);
        setName(dept.name);
        setDescription(dept.description);
        setEmployees(emps.filter((e) => e.departmentId === id));
        setTodayShifts(shifts);
        setTodayAttendance(att);
        setError(null);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to load department.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [id, dataVersion, today]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!department) return;
    setSaving(true);
    try {
      const updated = await employeeService.updateDepartment(department.id, {
        name,
        description,
      });
      setDepartment(updated);
      setEditMode(false);
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Department updated',
        description: `${updated.name} saved.`,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Loading department…
      </div>
    );
  }

  if (error || !department) {
    return (
      <div className="space-y-4">
        <Link
          to="/departments"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Departments</span>
        </Link>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {error ?? 'Department not found.'}
        </div>
      </div>
    );
  }

  const presentIds = new Set(
    todayAttendance
      .filter(
        (r) =>
          r.status === 'Verified' || r.status === 'Approved by Exception'
      )
      .map((r) => r.employeeId)
  );

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/departments"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Departments</span>
        </Link>

        <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {department.name} ({department.code})
            </h1>
            <p className="mt-0.5 text-sm text-slate-600">
              {department.category} · {department.description}
            </p>
          </div>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setEditMode((v) => !v)}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {editMode ? 'Cancel Edit' : 'Edit Department'}
            </button>
          )}
        </div>
      </div>

      {editMode && isAdmin && (
        <form
          onSubmit={handleSave}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="edit-dept-name"
                className="block text-xs font-medium text-slate-700"
              >
                Name
              </label>
              <input
                id="edit-dept-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="edit-dept-desc"
                className="block text-xs font-medium text-slate-700"
              >
                Description
              </label>
              <input
                id="edit-dept-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save Changes</span>
            </button>
          </div>
        </form>
      )}

      {/* Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Assigned Staff</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {employees.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Today&apos;s Scheduled Shifts
          </p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
            {todayShifts.filter((s) => s.status !== 'Cancelled').length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Today&apos;s Verified Attendance
          </p>
          <p className="mt-1 text-2xl font-bold text-teal-700 tabular-nums">
            {presentIds.size}
          </p>
        </div>
      </div>

      {/* Staff List */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">
            Department Employees &amp; Today&apos;s Status
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Specialty</th>
                <th className="px-4 py-3">Today&apos;s Shift</th>
                <th className="px-4 py-3">Attendance Today</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((emp) => {
                const shift = todayShifts.find(
                  (s) => s.assignedEmployeeId === emp.id
                );
                const att = todayAttendance.find(
                  (r) => r.employeeId === emp.id
                );
                return (
                  <tr key={emp.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <Link
                        to={`/employees/${emp.id}`}
                        className="font-semibold text-teal-700 hover:underline"
                      >
                        {emp.fullName}
                      </Link>
                      <p className="font-mono text-xs text-slate-500">
                        {emp.employeeId}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {emp.role}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {emp.specialty}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 tabular-nums">
                      {shift
                        ? `${shift.shiftType} (${formatISTTime(
                            shift.startTime
                          )}–${formatISTTime(shift.endTime)})`
                        : 'Off today'}
                    </td>
                    <td className="px-4 py-3">
                      {att ? (
                        <StatusBadge label={att.status} />
                      ) : (
                        <span className="text-xs text-slate-400">
                          Not scanned
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
