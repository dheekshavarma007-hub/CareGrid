import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, Save } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { employeeService } from '../services';
import type { Department, Employee, Role, StaffGroup } from '../types/caregrid';
import { ALL_ROLES, canManageEmployees } from '../utils/permissions';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';

const STAFF_GROUPS: StaffGroup[] = [
  'Doctors',
  'Nurses',
  'Allied Medical Staff',
  'Corporate/Operations',
];

export function EmployeeDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { currentUser, dataVersion, addToast, refreshAll } = useApp();
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role>('Nurse');
  const [staffGroup, setStaffGroup] = useState<StaffGroup>('Nurses');
  const [departmentId, setDepartmentId] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  const isAdmin = currentUser ? canManageEmployees(currentUser.role) : false;

  useEffect(() => {
    let active = true;
    (async () => {
      if (!id) return;
      try {
        const [emp, depts] = await Promise.all([
          employeeService.getById(id),
          employeeService.listDepartments(),
        ]);
        if (!active) return;
        setEmployee(emp);
        setDepartments(depts);
        setFullName(emp.fullName);
        setEmail(emp.email);
        setPhone(emp.phone);
        setRole(emp.role);
        setStaffGroup(emp.staffGroup);
        setDepartmentId(emp.departmentId);
        setSpecialty(emp.specialty);
        setError(null);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to load employee.'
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employee) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await employeeService.update(employee.id, {
        fullName,
        email,
        phone,
        role,
        staffGroup,
        departmentId,
        specialty,
      });
      setEmployee(updated);
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Profile updated',
        description: `${updated.fullName} (${updated.employeeId}) saved.`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async () => {
    if (!employee) return;
    setSaving(true);
    try {
      const updated = await employeeService.deactivate(employee.id);
      setEmployee(updated);
      setConfirmDeactivate(false);
      await refreshAll();
      addToast({
        type: 'info',
        title: 'Employee deactivated',
        description: `${updated.fullName} is now Inactive (record preserved).`,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Action failed',
        description:
          err instanceof Error ? err.message : 'Cannot deactivate employee.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Loading profile…
      </div>
    );
  }

  if (error && !employee) {
    return (
      <div className="space-y-4">
        <Link
          to="/employees"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Employees</span>
        </Link>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          {error}
        </div>
      </div>
    );
  }

  if (!employee) return null;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <Link
          to="/employees"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Back to Employees</span>
        </Link>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {employee.fullName}
            </h1>
            <p className="mt-0.5 text-sm text-slate-600 tabular-nums">
              {employee.employeeId} · {employee.hospitalName}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge label={employee.employmentStatus} />
            <StatusBadge label={employee.accountStatus} />
          </div>
        </div>
      </div>

      <form
        onSubmit={handleSave}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-6"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="edit-emp-name"
              className="block text-sm font-medium text-slate-700"
            >
              Full Name
            </label>
            <input
              id="edit-emp-name"
              type="text"
              disabled={!isAdmin}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label
              htmlFor="edit-emp-email"
              className="block text-sm font-medium text-slate-700"
            >
              Email
            </label>
            <input
              id="edit-emp-email"
              type="email"
              disabled={!isAdmin}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label
              htmlFor="edit-emp-phone"
              className="block text-sm font-medium text-slate-700"
            >
              Phone
            </label>
            <input
              id="edit-emp-phone"
              type="tel"
              disabled={!isAdmin}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label
              htmlFor="edit-emp-role"
              className="block text-sm font-medium text-slate-700"
            >
              Role
            </label>
            <select
              id="edit-emp-role"
              disabled={!isAdmin}
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-50"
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
              htmlFor="edit-emp-group"
              className="block text-sm font-medium text-slate-700"
            >
              Staff Group
            </label>
            <select
              id="edit-emp-group"
              disabled={!isAdmin}
              value={staffGroup}
              onChange={(e) => setStaffGroup(e.target.value as StaffGroup)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-50"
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
              htmlFor="edit-emp-dept"
              className="block text-sm font-medium text-slate-700"
            >
              Department
            </label>
            <select
              id="edit-emp-dept"
              disabled={!isAdmin}
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-50"
            >
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor="edit-emp-specialty"
              className="block text-sm font-medium text-slate-700"
            >
              Specialty
            </label>
            <input
              id="edit-emp-specialty"
              type="text"
              disabled={!isAdmin}
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm disabled:bg-slate-50"
            />
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            {error}
          </div>
        )}

        {isAdmin && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
            {employee.employmentStatus === 'Active' ? (
              <button
                type="button"
                onClick={() => setConfirmDeactivate(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Deactivate Employee</span>
              </button>
            ) : (
              <span className="text-xs text-slate-500">
                Employee is deactivated (historical records preserved).
              </span>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Saving…' : 'Save Changes'}</span>
            </button>
          </div>
        )}
      </form>

      <ConfirmDialog
        open={confirmDeactivate}
        title="Deactivate employee?"
        description={`Deactivating ${employee.fullName} (${employee.employeeId}) disables sign-in and prevents future shift assignments while keeping all historical records intact.`}
        confirmLabel="Deactivate"
        tone="danger"
        busy={saving}
        onConfirm={() => void handleDeactivate()}
        onCancel={() => setConfirmDeactivate(false)}
      />
    </div>
  );
}
