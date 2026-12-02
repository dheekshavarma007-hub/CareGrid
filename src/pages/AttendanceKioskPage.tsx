import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { ArrowLeft, RefreshCw, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { attendanceService } from '../services';
import type { QrSession } from '../types/caregrid';
import { formatBackupCode } from '../utils/crypto';
import { formatISTTimeWithSeconds } from '../utils/time';

export function AttendanceKioskPage() {
  const { settings, addToast } = useApp();
  const [point, setPoint] = useState(
    settings?.defaultAttendancePoint ?? 'Main Entrance'
  );
  const [session, setSession] = useState<QrSession | null>(null);
  const [rawToken, setRawToken] = useState('');
  const [qrPayload, setQrPayload] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(
    settings?.qrRefreshSeconds ?? 45
  );
  const [error, setError] = useState<string | null>(null);

  const refreshSeconds = settings?.qrRefreshSeconds ?? 45;
  const points = settings?.attendancePoints ?? [
    'Main Entrance',
    'Emergency Gate',
    'Outpatient Lobby',
  ];

  const issueNewToken = useCallback(
    async (selectedPoint: string) => {
      try {
        setError(null);
        const res = await attendanceService.generateKioskSession(selectedPoint);
        setSession(res.session);
        setRawToken(res.rawToken);
        setQrPayload(res.qrPayload);
        setSecondsLeft(refreshSeconds);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Failed to generate kiosk QR.';
        setError(msg);
        addToast({ type: 'error', title: 'Kiosk error', description: msg });
      }
    },
    [refreshSeconds, addToast]
  );

  useEffect(() => {
    void issueNewToken(point);
  }, [point, issueNewToken]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          void issueNewToken(point);
          return refreshSeconds;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [point, refreshSeconds, issueNewToken]);

  const radius = 32;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.max(0, Math.min(1, secondsLeft / refreshSeconds));
  const strokeDashoffset = circumference * (1 - progress);

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-white">
      {/* Minimal Kiosk Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 px-6 py-4">
        <div className="flex items-center gap-4">
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Dashboard</span>
          </Link>
          <div>
            <p className="text-sm font-bold text-white">
              {settings?.hospitalName ?? 'CareGrid City Hospital, Bengaluru'}
            </p>
            <p className="text-xs text-teal-400">
              Live Attendance Kiosk · Single-use rotating QR
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label htmlFor="kiosk-point" className="text-xs text-slate-300">
            Attendance Point
          </label>
          <select
            id="kiosk-point"
            value={point}
            onChange={(e) => setPoint(e.target.value)}
            className="h-9 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-medium text-white"
          >
            {points.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void issueNewToken(point)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Rotate Now</span>
          </button>
        </div>
      </header>

      {/* Main Full-Screen QR Display */}
      <main className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        {error ? (
          <div className="max-w-md rounded-xl border border-rose-500/40 bg-rose-950/60 p-6 text-sm text-rose-200">
            {error}
          </div>
        ) : (
          <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-white p-8 text-slate-900 shadow-2xl">
            <div className="flex items-center justify-between gap-4">
              <div className="text-left">
                <p className="text-xs font-semibold text-teal-700">
                  Attendance Point
                </p>
                <h1 className="text-2xl font-bold text-slate-900">{point}</h1>
                <p className="mt-0.5 text-xs text-slate-500">
                  {settings?.hospitalName ?? 'CareGrid City Hospital, Bengaluru'}
                </p>
              </div>

              {/* Countdown Ring */}
              <div
                className="relative flex h-20 w-20 shrink-0 items-center justify-center"
                aria-label={`Token refreshes in ${secondsLeft} seconds`}
              >
                <svg className="h-20 w-20 -rotate-90" viewBox="0 0 80 80">
                  <circle
                    cx="40"
                    cy="40"
                    r={radius}
                    fill="none"
                    stroke="#E2E8F0"
                    strokeWidth="6"
                  />
                  <circle
                    cx="40"
                    cy="40"
                    r={radius}
                    fill="none"
                    stroke="#0D9488"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={strokeDashoffset}
                    style={{ transition: 'stroke-dashoffset 0.35s linear' }}
                  />
                </svg>
                <span className="absolute text-lg font-bold text-slate-900 tabular-nums">
                  {secondsLeft}s
                </span>
              </div>
            </div>

            <div className="my-6 flex justify-center rounded-xl border border-slate-200 bg-white p-5">
              {qrPayload ? (
                <QRCodeSVG
                  value={qrPayload}
                  size={260}
                  level="M"
                  includeMargin={false}
                />
              ) : (
                <div className="flex h-[260px] w-[260px] items-center justify-center text-xs text-slate-400">
                  Generating QR…
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium text-slate-500">
                Backup code (only when camera is unavailable)
              </p>
              <p
                data-testid="kiosk-backup-code"
                className="mt-1.5 font-mono text-base font-bold tracking-wider text-slate-900 tabular-nums select-all"
              >
                {rawToken ? formatBackupCode(rawToken) : '—'}
              </p>
              {session && (
                <p className="mt-2 flex items-center justify-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                  <ShieldCheck
                    className="h-3.5 w-3.5 text-teal-700"
                    aria-hidden="true"
                  />
                  <span>
                    Single-use SHA-256 token · Issued{' '}
                    {formatISTTimeWithSeconds(session.issuedAt)} · Expires{' '}
                    {formatISTTimeWithSeconds(session.expiresAt)}
                  </span>
                </p>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
