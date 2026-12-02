import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, UserPlus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { employeeService, settingsService } from '../services';
import type { Department, Role, StaffGroup } from '../types/caregrid';
import { ALL_ROLES } from '../utils/permissions';

const STAFF_GROUPS: StaffGroup[] = [
  'Doctors',
  'Nurses',
  'Allied Medical Staff',
  'Corporate/Operations',
];

export function EmployeeFormPage() {
  const navigate = useNavigate();
  const { addToast, refreshAll } = useApp();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [hospitalName, setHospitalName] = useState('CareGrid City Hospital, Bengaluru');

  const [employeeId, setEmployeeId] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role>('Nurse');
  const [staffGroup, setStaffGroup] = useState<StaffGroup>('Nurses');
  const [departmentId, setDepartmentId] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [employmentStatus, setEmploymentStatus] = useState<'Active' | 'Inactive'>('Active');
  const [initialPassword, setInitialPassword] = useState('CareGrid@2026');

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    (async () => {
      const [depts, s] = await Promise.all([
        employeeService.listDepartments(),
        settingsService.getSettings(),
      ]);
      setDepartments(depts);
      setHospitalName(s.hospitalName);
      if (depts[0]) setDepartmentId(depts[0].id);
    })();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const created = await employeeService.create({
        employeeId,
        fullName,
        email,
        phone,
        role,
        staffGroup,
        departmentId,
        specialty,
        hospitalName,
        employmentStatus,
        initialPassword,
      });
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Employee added',
        description: `${created.fullName} (${created.employeeId}) is now in the directory.`,
      });
      navigate(`/employees/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add employee.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div>
        <Link
          to="/employees"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Employees</span>
        </Link>
        <h1 className="mt-2 text-xl font-bold text-slate-900">
          Add New Employee
        </h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Employee ID and email must be unique across {hospitalName}.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-6"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="new-emp-id"
              className="block text-sm font-medium text-slate-700"
            >
              Employee ID *
            </label>
            <input
              id="new-emp-id"
              type="text"
              required
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              placeholder="e.g. CG041"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm uppercase focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="new-emp-name"
              className="block text-sm font-medium text-slate-700"
            >
              Full Name *
            </label>
            <input
              id="new-emp-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Kavitha Sharma"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="new-emp-email"
              className="block text-sm font-medium text-slate-700"
            >
              Email *
            </label>
            <input
              id="new-emp-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="cg041@example.test"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="new-emp-phone"
              className="block text-sm font-medium text-slate-700"
            >
              Phone
            </label>
            <input
              id="new-emp-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98450 00000"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="new-emp-role"
              className="block text-sm font-medium text-slate-700"
            >
              Role *
            </label>
            <select
              id="new-emp-role"
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-teal-600 focus:outline-none"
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
              htmlFor="new-emp-group"
              className="block text-sm font-medium text-slate-700"
            >
              Staff Group *
            </label>
            <select
              id="new-emp-group"
              value={staffGroup}
              onChange={(e) => setStaffGroup(e.target.value as StaffGroup)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-teal-600 focus:outline-none"
            >
              {STAFF_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="new-emp-dept"
              className="block text-sm font-medium text-slate-700"
            >
              Department *
            </label>
            <select
              id="new-emp-dept"
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-teal-600 focus:outline-none"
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
              htmlFor="new-emp-specialty"
              className="block text-sm font-medium text-slate-700"
            >
              Specialty
            </label>
            <input
              id="new-emp-specialty"
              type="text"
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value)}
              placeholder="e.g. Critical Care Nursing"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="new-emp-status"
              className="block text-sm font-medium text-slate-700"
            >
              Employment Status
            </label>
            <select
              id="new-emp-status"
              value={employmentStatus}
              onChange={(e) =>
                setEmploymentStatus(e.target.value as 'Active' | 'Inactive')
              }
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-teal-600 focus:outline-none"
            >
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="new-emp-pass"
              className="block text-sm font-medium text-slate-700"
            >
              Initial Password
            </label>
            <input
              id="new-emp-pass"
              type="password"
              minLength={8}
              value={initialPassword}
              onChange={(e) => setInitialPassword(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <Link
            to="/employees"
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? 'Saving…' : 'Create Employee'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
