import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { attendanceService, employeeService } from '../services';
import type {
  AttendanceRecord,
  Department,
  Role,
} from '../types/caregrid';
import { formatISTDate, formatISTTime } from '../utils/time';
import { StatusBadge } from '../components/StatusBadge';

type DisplayEmp = {
  id: string;
  employeeId: string;
  fullName: string;
  role: Role;
  departmentId: string;
};

export function AttendanceRecordsPage() {
  const { currentUser, dataVersion } = useApp();
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [employees, setEmployees] = useState<DisplayEmp[]>([]);
  const [loading, setLoading] = useState(true);

  const [dateFilter, setDateFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [recs, depts, emps] = await Promise.all([
          attendanceService.listRecords(),
          employeeService.listDepartments(),
          employeeService.listAllNamesForDisplay(),
        ]);
        if (!active) return;
        setRecords(recs);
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

  const filtered = useMemo(() => {
    return records.filter((r) => {
      if (dateFilter && r.date !== dateFilter) return false;
      if (deptFilter && r.departmentId !== deptFilter) return false;
      if (statusFilter && r.status !== statusFilter) return false;
      return true;
    });
  }, [records, dateFilter, deptFilter, statusFilter]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          Attendance Management
        </h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Showing <span className="font-semibold tabular-nums">{filtered.length}</span>{' '}
          attendance record(s) with QR, GPS, and verification source details.
        </p>
      </div>

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <div>
          <label
            htmlFor="att-date"
            className="block text-xs font-medium text-slate-600"
          >
            Date
          </label>
          <input
            id="att-date"
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs tabular-nums"
          />
        </div>

        <div>
          <label
            htmlFor="att-dept"
            className="block text-xs font-medium text-slate-600"
          >
            Department
          </label>
          <select
            id="att-dept"
            disabled={currentUser?.role === 'Department Head'}
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs disabled:bg-slate-50"
          >
            <option value="">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="att-status"
            className="block text-xs font-medium text-slate-600"
          >
            Status
          </label>
          <select
            id="att-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
          >
            <option value="">All statuses</option>
            <option value="Verified">Verified</option>
            <option value="Approved by Exception">Approved by Exception</option>
            <option value="Pending Review">Pending Review</option>
            <option value="Failed Verification">Failed Verification</option>
            <option value="Rejected">Rejected</option>
          </select>
        </div>
      </div>

      {/* Records Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading attendance records…
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No attendance records match your filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Check-in</th>
                  <th className="px-4 py-3">Check-out</th>
                  <th className="px-4 py-3">GPS Status</th>
                  <th className="px-4 py-3">QR Status</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.slice(0, 120).map((r) => {
                  const emp = empMap.get(r.employeeId);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 text-xs">
                        <p className="font-semibold text-slate-900">
                          {emp?.fullName ?? r.employeeId}
                        </p>
                        <p className="font-mono text-slate-500">
                          {emp?.employeeId}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {deptMap.get(r.departmentId)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatISTDate(r.date)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 tabular-nums">
                        {formatISTTime(r.checkInTime)}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 tabular-nums">
                        {formatISTTime(r.checkOutTime)}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span
                          className={`font-semibold ${
                            r.gpsPassed ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {r.gpsPassed ? 'Passed' : 'Failed'}
                        </span>
                        <span className="block text-[11px] text-slate-500">
                          {r.gpsDistanceMeters !== null
                            ? `${r.gpsDistanceMeters}m · `
                            : ''}
                          {r.gpsSource}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <span
                          className={`font-semibold ${
                            r.qrPassed ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {r.qrPassed ? 'Passed' : 'Failed'}
                        </span>
                        <span className="block text-[11px] text-slate-500">
                          {r.verificationMethod}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge label={r.status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
