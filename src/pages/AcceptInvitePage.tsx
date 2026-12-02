import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, KeyRound } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { authService } from '../services';
import type { Invitation, InvitationStatus } from '../types/caregrid';
import { StatusBadge } from '../components/StatusBadge';

export function AcceptInvitePage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { refreshAll, addToast } = useApp();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [status, setStatus] = useState<InvitationStatus>('Pending');
  const [departmentName, setDepartmentName] = useState('');
  const [hospitalName, setHospitalName] = useState('');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      if (!token) {
        setError('Missing invitation token.');
        setLoading(false);
        return;
      }
      try {
        const res = await authService.getInvitationByToken(token);
        if (!active) return;
        setInvitation(res.invitation);
        setStatus(res.status);
        setDepartmentName(res.departmentName);
        setHospitalName(res.hospitalName);
        setFullName(res.invitation.fullName);
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Invitation link invalid.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setError(null);
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await authService.acceptInvitation({
        token,
        fullName,
        phone,
        password,
      });
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Account activated',
        description: 'Welcome to CareGrid. Your profile is now active.',
      });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to activate invitation.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F7FA] px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        <div className="flex flex-col items-center text-center">
          <img
            src="/assets/aistudio/image_3a807e0e.png"
            alt="CareGrid Logo"
            className="h-16 w-auto object-contain"
            referrerPolicy="no-referrer"
          />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            Staff Account Activation
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            {hospitalName || 'CareGrid City Hospital, Bengaluru'}
          </p>
        </div>

        {loading ? (
          <p className="mt-6 text-center text-sm text-slate-500">
            Verifying invitation link…
          </p>
        ) : error && !invitation ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              {error}
            </div>
            <Link
              to="/login"
              className="block text-center text-sm font-semibold text-teal-700 hover:underline"
            >
              Return to sign in
            </Link>
          </div>
        ) : invitation ? (
          <div className="mt-6">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  {invitation.email}
                </span>
                <StatusBadge label={status} />
              </div>
              <p className="mt-1.5 text-slate-600">
                Role: <span className="font-medium">{invitation.role}</span> ·
                Department: <span className="font-medium">{departmentName}</span>
              </p>
            </div>

            {status !== 'Pending' ? (
              <div className="mt-4 space-y-4">
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  This invitation link is {status.toLowerCase()} and can no
                  longer be used. Ask your Hospital Admin to resend a new
                  invitation.
                </p>
                <Link
                  to="/login"
                  className="block text-center text-sm font-semibold text-teal-700 hover:underline"
                >
                  Go to sign in
                </Link>
              </div>
            ) : (
              <form onSubmit={handleActivate} className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="invite-fullname"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Full name
                  </label>
                  <input
                    id="invite-fullname"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="invite-phone"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Phone number
                  </label>
                  <input
                    id="invite-phone"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98450 00000"
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="invite-password"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Create password (min 8 characters)
                  </label>
                  <input
                    id="invite-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="invite-confirm-password"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Confirm password
                  </label>
                  <input
                    id="invite-confirm-password"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm focus:border-teal-600 focus:outline-none"
                  />
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {submitting ? (
                    <KeyRound className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {submitting ? 'Activating…' : 'Set password & activate'}
                  </span>
                </button>
              </form>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
