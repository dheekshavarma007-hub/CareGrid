import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, MailPlus, RefreshCw, XCircle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { employeeService, getInvitationStatus } from '../services';
import type { Department, Invitation, Role, StaffGroup } from '../types/caregrid';
import { ALL_ROLES } from '../utils/permissions';
import { formatISTDate } from '../utils/time';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';

export function InvitationsPage() {
  const { dataVersion, addToast, refreshAll } = useApp();
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('Nurse');
  const [staffGroup, setStaffGroup] = useState<StaffGroup>('Nurses');
  const [departmentId, setDepartmentId] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<Invitation | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [invs, depts] = await Promise.all([
          employeeService.listInvitations(),
          employeeService.listDepartments(),
        ]);
        if (!active) return;
        setInvitations(invs);
        setDepartments(depts);
        if (depts[0] && !departmentId) setDepartmentId(depts[0].id);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dataVersion, departmentId]);

  const deptMap = new Map(departments.map((d) => [d.id, d.name]));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const inv = await employeeService.createInvitation({
        fullName,
        email,
        role,
        staffGroup,
        departmentId,
        specialty,
      });
      setFullName('');
      setEmail('');
      setSpecialty('');
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Invitation created',
        description: `Single-use onboarding link generated for ${inv.email} (expires in 7 days).`,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to create invitation.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyLink = async (token: string) => {
    const url = `${window.location.origin}/invite/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      addToast({
        type: 'info',
        title: 'Link copied',
        description: url,
      });
    } catch {
      addToast({
        type: 'info',
        title: 'Invitation path',
        description: `/invite/${token}`,
      });
    }
  };

  const handleResend = async (inv: Invitation) => {
    try {
      await employeeService.resendInvitation(inv.id);
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Invitation resent',
        description: `A fresh 7-day link was generated for ${inv.email}.`,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Unable to resend',
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    try {
      await employeeService.revokeInvitation(revokeTarget.id);
      setRevokeTarget(null);
      await refreshAll();
      addToast({
        type: 'info',
        title: 'Invitation revoked',
        description: `${revokeTarget.email} can no longer use the old link.`,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Unable to revoke',
        description: err instanceof Error ? err.message : 'Error',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Staff Invitations</h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Create single-use onboarding links (valid for 7 days). Email delivery is
          not configured in prototype mode — copy or open the invite link directly.
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="rounded-xl border border-slate-200 bg-white p-5"
      >
        <h2 className="text-base font-semibold text-slate-900">
          Create New Invitation
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label
              htmlFor="inv-name"
              className="block text-xs font-medium text-slate-700"
            >
              Full Name *
            </label>
            <input
              id="inv-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Priya Deshmukh"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="inv-email"
              className="block text-xs font-medium text-slate-700"
            >
              Email *
            </label>
            <input
              id="inv-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@example.test"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="inv-role"
              className="block text-xs font-medium text-slate-700"
            >
              Role *
            </label>
            <select
              id="inv-role"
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
              htmlFor="inv-group"
              className="block text-xs font-medium text-slate-700"
            >
              Staff Group *
            </label>
            <select
              id="inv-group"
              value={staffGroup}
              onChange={(e) => setStaffGroup(e.target.value as StaffGroup)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm focus:border-teal-600 focus:outline-none"
            >
              <option value="Doctors">Doctors</option>
              <option value="Nurses">Nurses</option>
              <option value="Allied Medical Staff">Allied Medical Staff</option>
              <option value="Corporate/Operations">Corporate/Operations</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="inv-dept"
              className="block text-xs font-medium text-slate-700"
            >
              Department *
            </label>
            <select
              id="inv-dept"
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
              htmlFor="inv-spec"
              className="block text-xs font-medium text-slate-700"
            >
              Specialty
            </label>
            <input
              id="inv-spec"
              type="text"
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value)}
              placeholder="e.g. Critical Care Nursing"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
            />
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
          >
            {error}
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
          >
            <MailPlus className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? 'Creating…' : 'Create Invitation'}</span>
          </button>
        </div>
      </form>

      {/* Invitation List */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading invitations…
          </div>
        ) : invitations.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No invitations created yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Invitee</th>
                  <th className="px-4 py-3">Role &amp; Department</th>
                  <th className="px-4 py-3">Expires</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invitations.map((inv) => {
                  const status = getInvitationStatus(inv);
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900">
                          {inv.fullName}
                        </p>
                        <p className="text-xs text-slate-500">{inv.email}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <p className="font-medium text-slate-900">{inv.role}</p>
                        <p>{deptMap.get(inv.departmentId)}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 tabular-nums">
                        {formatISTDate(inv.expiresAt)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge label={status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          {status === 'Pending' && (
                            <>
                              <Link
                                to={`/invite/${inv.token}`}
                                className="rounded border border-teal-200 bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                              >
                                Open link
                              </Link>
                              <button
                                type="button"
                                onClick={() => void handleCopyLink(inv.token)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Copy className="h-3 w-3" aria-hidden="true" />
                                <span>Copy</span>
                              </button>
                            </>
                          )}
                          {status !== 'Used' && (
                            <button
                              type="button"
                              onClick={() => void handleResend(inv)}
                              className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <RefreshCw className="h-3 w-3" aria-hidden="true" />
                              <span>Resend</span>
                            </button>
                          )}
                          {status === 'Pending' && (
                            <button
                              type="button"
                              onClick={() => setRevokeTarget(inv)}
                              className="inline-flex items-center gap-1 rounded border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                            >
                              <XCircle className="h-3 w-3" aria-hidden="true" />
                              <span>Revoke</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={revokeTarget !== null}
        title="Revoke invitation?"
        description={`Revoking the invitation for ${revokeTarget?.email} immediately invalidates its onboarding link.`}
        confirmLabel="Revoke Invitation"
        tone="danger"
        onConfirm={() => void handleRevoke()}
        onCancel={() => setRevokeTarget(null)}
      />
    </div>
  );
}
