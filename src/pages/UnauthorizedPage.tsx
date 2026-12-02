import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function UnauthorizedPage() {
  const { currentUser } = useApp();

  return (
    <div className="mx-auto max-w-lg py-12">
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-rose-50 text-rose-700">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-900">Unauthorised</h1>
        <p className="mt-2 text-sm text-slate-600">
          Your current role ({currentUser?.role ?? 'Staff'}) does not have
          permission to view this page or action.
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link
            to="/dashboard"
            className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
