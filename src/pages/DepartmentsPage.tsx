import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Plus } from 'lucide-react';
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
import { getTodayIST } from '../utils/time';

export function DepartmentsPage() {
  const { currentUser, dataVersion, addToast, refreshAll } = useApp();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [todayShifts, setTodayShifts] = useState<Shift[]>([]);
  const [todayAttendance, setTodayAttendance] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [category, setCategory] = useState<Department['category']>('Clinical');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  const today = getTodayIST();
  const isAdmin = currentUser ? canEditDepartments(currentUser.role) : false;

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [depts, emps, shifts, att] = await Promise.all([
          employeeService.listDepartments(),
          employeeService.list(),
          shiftService.list({ date: today }),
          attendanceService.listRecords({ date: today }),
        ]);
        if (!active) return;
        setDepartments(depts);
        setEmployees(emps);
        setTodayShifts(shifts);
        setTodayAttendance(att);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dataVersion, today]);

  const visibleDepartments =
    currentUser?.role === 'Department Head'
      ? departments.filter((d) => d.id === currentUser.departmentId)
      : departments;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const created = await employeeService.createDepartment({
        name,
        code,
        category,
        headEmployeeId: null,
        description,
      });
      setName('');
      setCode('');
      setDescription('');
      setShowAdd(false);
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Department added',
        description: `${created.name} (${created.code}) is now active.`,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to create department.'
      );
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Departments</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            <span className="font-semibold tabular-nums">
              {visibleDepartments.length}
            </span>{' '}
            departments with live headcount, today&apos;s scheduled staffing,
            and verified attendance.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap self-start"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{showAdd ? 'Close Form' : 'Add Department'}</span>
          </button>
        )}
      </div>

      {showAdd && isAdmin && (
        <form
          onSubmit={handleCreate}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
        >
          <h2 className="text-base font-semibold text-slate-900">
            Add Department
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="dept-name"
                className="block text-xs font-medium text-slate-700"
              >
                Department Name *
              </label>
              <input
                id="dept-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Oncology"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="dept-code"
                className="block text-xs font-medium text-slate-700"
              >
                Code *
              </label>
              <input
                id="dept-code"
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. ONCO"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm uppercase focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="dept-cat"
                className="block text-xs font-medium text-slate-700"
              >
                Category
              </label>
              <select
                id="dept-cat"
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as Department['category'])
                }
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="Clinical">Clinical</option>
                <option value="Allied">Allied</option>
                <option value="Corporate & Support">Corporate &amp; Support</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <label
                htmlFor="dept-desc"
                className="block text-xs font-medium text-slate-700"
              >
                Description
              </label>
              <input
                id="dept-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief operational overview"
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
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              Create Department
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500">
          Loading departments…
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visibleDepartments.map((dept) => {
            const deptStaff = employees.filter(
              (e) =>
                e.departmentId === dept.id && e.employmentStatus === 'Active'
            );
            const deptScheduledToday = todayShifts.filter(
              (s) => s.departmentId === dept.id && s.status !== 'Cancelled'
            );
            const deptPresentIds = new Set(
              todayAttendance
                .filter(
                  (r) =>
                    r.departmentId === dept.id &&
                    (r.status === 'Verified' ||
                      r.status === 'Approved by Exception')
                )
                .map((r) => r.employeeId)
            );

            return (
              <Link
                key={dept.id}
                to={`/departments/${dept.id}`}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-teal-300"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-teal-700">
                      {dept.code}
                    </span>
                    <span className="text-xs text-slate-500">
                      {dept.category}
                    </span>
                  </div>
                  <h2 className="mt-1.5 flex items-center gap-2 text-base font-semibold text-slate-900">
                    <Building2
                      className="h-4 w-4 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                    <span>{dept.name}</span>
                  </h2>
                  <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                    {dept.description}
                  </p>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-center text-xs">
                  <div>
                    <p className="text-slate-400">Staff</p>
                    <p className="font-bold text-slate-900 tabular-nums">
                      {deptStaff.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Shifts today</p>
                    <p className="font-bold text-slate-900 tabular-nums">
                      {deptScheduledToday.length}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Present</p>
                    <p className="font-bold text-teal-700 tabular-nums">
                      {deptPresentIds.size}
                    </p>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
