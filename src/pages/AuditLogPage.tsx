import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { reportService } from '../services';
import type { AuditLogEntry } from '../types/caregrid';
import { formatISTDate, formatISTTime } from '../utils/time';

export function AuditLogPage() {
  const { dataVersion } = useApp();
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const list = await reportService.getAuditLogs();
        if (active) setLogs(list);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dataVersion]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.action.toLowerCase().includes(q) ||
        l.actorName.toLowerCase().includes(q) ||
        l.summary.toLowerCase().includes(q) ||
        l.entityType.toLowerCase().includes(q)
    );
  }, [logs, query]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Audit Log</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Hospital Admin record of all significant workforce, shift,
            attendance, settings, and replacement actions.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <label htmlFor="audit-search" className="sr-only">
            Search audit log
          </label>
          <input
            id="audit-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by actor, action, summary…"
            className="h-10 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-sm"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading audit entries…
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No matching audit log entries.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">When (IST)</th>
                  <th className="px-4 py-3">Who</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatISTDate(entry.timestamp)} ·{' '}
                      {formatISTTime(entry.timestamp)}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="font-semibold text-slate-900">
                        {entry.actorName}
                      </p>
                      <p className="text-slate-500">{entry.actorRole}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-teal-800">
                      {entry.action}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {entry.summary}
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
