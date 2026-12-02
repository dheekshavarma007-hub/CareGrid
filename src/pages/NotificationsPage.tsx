import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { notificationService } from '../services';
import type { NotificationItem } from '../types/caregrid';
import { formatISTDate, formatISTTime } from '../utils/time';
import { StatusBadge } from '../components/StatusBadge';

export function NotificationsPage() {
  const { dataVersion, refreshAll } = useApp();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const list = await notificationService.listForCurrentUser();
        if (active) setItems(list);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dataVersion]);

  const handleMarkRead = async (id: string) => {
    await notificationService.markRead(id);
    await refreshAll();
  };

  const handleMarkAllRead = async () => {
    await notificationService.markAllRead();
    await refreshAll();
  };

  const unreadCount = items.filter((n) => !n.read).length;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Notifications</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            <span className="font-semibold tabular-nums">{unreadCount}</span>{' '}
            unread notification(s) · Urgent, Important, and Routine operational
            events.
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void handleMarkAllRead()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <CheckCheck className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <span>Mark all as read</span>
          </button>
        )}
      </div>

      <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading notifications…
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center">
            <Bell
              className="mx-auto h-8 w-8 text-slate-300"
              aria-hidden="true"
            />
            <p className="mt-2 text-sm text-slate-500">
              You have no notifications yet.
            </p>
          </div>
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className={`flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center ${
                n.read ? 'bg-white' : 'bg-teal-50/40'
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge label={n.tier} />
                  <span className="text-xs text-slate-400 tabular-nums">
                    {formatISTDate(n.createdAt)} · {formatISTTime(n.createdAt)}
                  </span>
                  {!n.read && (
                    <span className="text-xs font-semibold text-teal-700">
                      Unread
                    </span>
                  )}
                </div>
                <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                <p className="text-xs text-slate-600">{n.message}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Link
                  to={n.linkTo}
                  onClick={() => void handleMarkRead(n.id)}
                  className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                >
                  Open record
                </Link>
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => void handleMarkRead(n.id)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Mark read
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
