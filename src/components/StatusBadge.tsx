import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Info,
  ShieldAlert,
  XCircle,
} from 'lucide-react';

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE_MAP: Record<string, Tone> = {
  Verified: 'success',
  Active: 'success',
  Approved: 'success',
  'Approved by Exception': 'info',
  Filled: 'success',
  Used: 'success',
  Normal: 'success',
  Scheduled: 'info',
  Completed: 'neutral',
  Routine: 'neutral',
  'Pending Review': 'warning',
  Pending: 'warning',
  Watch: 'warning',
  Important: 'warning',
  Invited: 'info',
  'Failed Verification': 'danger',
  Rejected: 'danger',
  Inactive: 'neutral',
  Disabled: 'danger',
  Revoked: 'danger',
  Expired: 'warning',
  Cancelled: 'neutral',
  Uncovered: 'danger',
  Unfilled: 'danger',
  Draft: 'warning',
  Cover: 'info',
  Open: 'danger',
  High: 'danger',
  Urgent: 'danger',
  'Insufficient data': 'neutral',
  Eligible: 'success',
  Ineligible: 'danger',
};

const TONE_CLASSES: Record<Tone, string> = {
  success: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  danger: 'bg-rose-50 text-rose-800 border-rose-200',
  info: 'bg-sky-50 text-sky-800 border-sky-200',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
};

function renderToneIcon(tone: Tone) {
  switch (tone) {
    case 'success':
      return <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'warning':
      return <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'danger':
      return <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    case 'info':
      return <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
    default:
      return <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function StatusBadge({
  label,
  tone,
}: {
  label: string;
  tone?: Tone;
}) {
  const resolvedTone = tone ?? TONE_MAP[label] ?? 'neutral';
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_CLASSES[resolvedTone]}`}
    >
      {label === 'Urgent' ? (
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      ) : (
        renderToneIcon(resolvedTone)
      )}
      <span>{label}</span>
    </span>
  );
}
