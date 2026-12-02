import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { employeeService } from '../services';
import type { Department, Employee, Role, StaffGroup } from '../types/caregrid';
import { ALL_ROLES, canManageEmployees } from '../utils/permissions';
import { StatusBadge } from '../components/StatusBadge';

const STAFF_GROUPS: StaffGroup[] = [
  'Doctors',
  'Nurses',
  'Allied Medical Staff',
  'Corporate/Operations',
];

export function EmployeesPage() {
  const { currentUser, dataVersion } = useApp();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState<Role | ''>('');
  const [groupFilter, setGroupFilter] = useState<StaffGroup | ''>('');
  const [statusFilter, setStatusFilter] = useState<'Active' | 'Inactive' | ''>('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [emps, depts] = await Promise.all([
          employeeService.list(),
          employeeService.listDepartments(),
        ]);
        if (active) {
          setEmployees(emps);
          setDepartments(depts);
        }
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (deptFilter && e.departmentId !== deptFilter) return false;
      if (roleFilter && e.role !== roleFilter) return false;
      if (groupFilter && e.staffGroup !== groupFilter) return false;
      if (statusFilter && e.employmentStatus !== statusFilter) return false;
      if (q) {
        const deptName = (deptMap.get(e.departmentId) ?? '').toLowerCase();
        const hit =
          e.fullName.toLowerCase().includes(q) ||
          e.employeeId.toLowerCase().includes(q) ||
          e.email.toLowerCase().includes(q) ||
          e.specialty.toLowerCase().includes(q) ||
          deptName.includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [employees, deptFilter, roleFilter, groupFilter, statusFilter, search, deptMap]);

  const isAdmin = currentUser ? canManageEmployees(currentUser.role) : false;

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Employee Directory
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Showing <span className="font-semibold tabular-nums">{filtered.length}</span> of{' '}
            <span className="font-semibold tabular-nums">{employees.length}</span> staff records
          </p>
        </div>

        {isAdmin && (
          <Link
            to="/employees/new"
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 whitespace-nowrap self-start"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add Employee</span>
          </Link>
        )}
      </div>

      {/* Search & Filters */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <label htmlFor="emp-search" className="sr-only">
            Search employees
          </label>
          <input
            id="emp-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name, ID, email, specialty…"
            className="h-10 w-full rounded-lg border border-slate-300 pr-3 pl-9 text-sm focus:border-teal-600 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="emp-filter-dept" className="sr-only">
            Filter by department
          </label>
          <select
            id="emp-filter-dept"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-teal-600 focus:outline-none"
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
          <label htmlFor="emp-filter-role" className="sr-only">
            Filter by role
          </label>
          <select
            id="emp-filter-role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as Role | '')}
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-teal-600 focus:outline-none"
          >
            <option value="">All roles</option>
            {ALL_ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="emp-filter-group" className="sr-only">
            Filter by staff group
          </label>
          <select
            id="emp-filter-group"
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value as StaffGroup | '')}
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-teal-600 focus:outline-none"
          >
            <option value="">All staff groups</option>
            {STAFF_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="emp-filter-status" className="sr-only">
            Filter by employment status
          </label>
          <select
            id="emp-filter-status"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'Active' | 'Inactive' | '')
            }
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-teal-600 focus:outline-none"
          >
            <option value="">All statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading employees…
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No employees match your current filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-4 py-3">Name &amp; Email</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Role &amp; Group</th>
                  <th className="px-4 py-3">Specialty</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((emp) => (
                  <tr key={emp.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800 tabular-nums">
                      {emp.employeeId}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">
                        {emp.fullName}
                      </p>
                      <p className="text-xs text-slate-500">{emp.email}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {deptMap.get(emp.departmentId) ?? '—'}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-800">{emp.role}</p>
                      <p className="text-xs text-slate-500">{emp.staffGroup}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {emp.specialty}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge label={emp.employmentStatus} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        to={`/employees/${emp.id}`}
                        className="text-xs font-semibold text-teal-700 hover:underline"
                      >
                        View profile
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
