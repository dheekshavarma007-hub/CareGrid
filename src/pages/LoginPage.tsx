import React, { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Lock, LogIn, UserCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function LoginPage() {
  const { currentUser, login } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (currentUser) {
    const target =
      (location.state as { from?: string } | null)?.from || '/dashboard';
    return <Navigate to={target} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(identifier, password);
      const target =
        (location.state as { from?: string } | null)?.from || '/dashboard';
      navigate(target, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col justify-between bg-[#F4F7FA] px-4 py-8 sm:px-6">
      <div className="mx-auto my-auto w-full max-w-md">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
          {/* Prominent CareGrid Logo */}
          <div className="flex flex-col items-center text-center">
            <img
              src="/assets/aistudio/image_3a807e0e.png"
              alt="CareGrid - Hospital Workforce Management System"
              className="h-24 w-auto object-contain"
              referrerPolicy="no-referrer"
            />
            <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
              CareGrid Workforce Portal
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Bringing Every Hospital Team Together.
            </p>
            <p className="mt-1 text-xs font-medium text-teal-700">
              CareGrid City Hospital, Bengaluru
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-7 space-y-4">
            <div>
              <label
                htmlFor="login-identifier"
                className="block text-sm font-medium text-slate-700"
              >
                Email or Employee ID
              </label>
              <div className="relative mt-1.5">
                <UserCheck
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="login-identifier"
                  type="text"
                  autoComplete="username"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="e.g. CG017 or cg017@example.test"
                  className="h-11 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="h-11 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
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

            <button
              type="submit"
              disabled={submitting}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:opacity-50"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? 'Signing in…' : 'Sign in'}</span>
            </button>
          </form>

          <p className="mt-5 text-center text-xs leading-relaxed text-slate-500">
            Access is restricted to authorised hospital personnel. New staff
            accounts are activated via Hospital Admin invitation links.
          </p>
        </div>
      </div>

      <footer className="mt-8 text-center text-xs text-slate-500">
        CareGrid - Hospital Workforce Management System · Prototype with
        fictional data.
      </footer>
    </div>
  );
}
