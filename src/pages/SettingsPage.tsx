import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  KeyRound,
  RotateCcw,
  Save,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { authService, settingsService } from '../services';
import type { SystemSettings } from '../types/caregrid';
import { canEditHospitalSettings } from '../utils/permissions';
import { calculateDistanceMeters } from '../utils/time';
import { ConfirmDialog } from '../components/ConfirmDialog';

export function SettingsPage() {
  const { currentUser, settings, refreshAll, addToast } = useApp();
  const isAdmin = currentUser
    ? canEditHospitalSettings(currentUser.role)
    : false;

  // Password change state (all users)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwLoading, setPwLoading] = useState(false);

  // Admin settings form state
  const [form, setForm] = useState<SystemSettings | null>(settings);
  const [saving, setSaving] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [locStatus, setLocStatus] = useState<string | null>(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  // Check current device location against geofence if permitted
  const handleCheckMyLocation = (useAsCentre: boolean) => {
    if (!navigator.geolocation) {
      setLocStatus('Geolocation is not supported in this browser.');
      return;
    }
    setLocStatus('Reading current browser location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        if (useAsCentre && form) {
          setForm({
            ...form,
            geofenceLat: lat,
            geofenceLng: lng,
            geofenceConfiguredByAdmin: true,
          });
          setLocStatus(
            `Updated form centre to ${lat}, ${lng} (±${Math.round(
              pos.coords.accuracy
            )}m). Click Save Settings to apply.`
          );
        } else if (form) {
          const dist = calculateDistanceMeters(
            lat,
            lng,
            form.geofenceLat,
            form.geofenceLng
          );
          const inside = dist <= form.geofenceRadiusMeters;
          setLocStatus(
            `Current device is ${dist}m from configured centre (${
              inside ? 'INSIDE' : 'OUTSIDE'
            } ${form.geofenceRadiusMeters}m radius).`
          );
        }
      },
      (err) => {
        setLocStatus(`Unable to read location (${err.message}).`);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      addToast({
        type: 'error',
        title: 'Password mismatch',
        description: 'New password and confirmation do not match.',
      });
      return;
    }
    setPwLoading(true);
    try {
      await authService.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      addToast({
        type: 'success',
        title: 'Password updated',
        description: 'Your salted PBKDF2 password hash has been updated.',
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Password change failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setPwLoading(false);
    }
  };

  const handleSaveAdminSettings = async (
    e: React.FormEvent,
    markGeofenceSaved = true
  ) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      await settingsService.updateSettings({
        ...form,
        geofenceConfiguredByAdmin:
          markGeofenceSaved || form.geofenceConfiguredByAdmin,
      });
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Settings saved',
        description: 'Hospital rules, geofence, and workload weights updated.',
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Invalid setting',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleResetPrototype = async () => {
    setSaving(true);
    try {
      await settingsService.resetPrototypeData();
      setResetConfirmOpen(false);
      await refreshAll();
      addToast({
        type: 'info',
        title: 'Prototype data reset',
        description: 'All 40 employees, 20 departments, and 10 scenarios restored.',
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Reset failed',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Settings</h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Account security{isAdmin ? ', geofence calibration, shift/workload rules, and prototype tools' : ''}.
        </p>
      </div>

      {/* System & Integration Status */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-xs font-semibold text-slate-500">
            System status
          </h2>
          <p className="mt-1 text-sm font-semibold text-slate-900">
            Prototype mode: data is stored on this device
          </p>
          <p className="mt-1 text-xs text-slate-500">
            All changes persist across browser refreshes. Supabase schema and
            Edge Functions are prepared separately for later deployment.
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-xs font-semibold text-slate-500">
            Integrations status
          </h2>
          <dl className="mt-2 space-y-1 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-600">SMS Gateway</dt>
              <dd className="font-medium text-slate-500">Not configured</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Email Delivery</dt>
              <dd className="font-medium text-slate-500">Not configured</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Mobile Push</dt>
              <dd className="font-medium text-slate-500">Not configured</dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Change Password (all authenticated users) */}
      <form
        onSubmit={handleChangePassword}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
      >
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <KeyRound className="h-4 w-4 text-teal-700" aria-hidden="true" />
          <span>Change Password</span>
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label
              htmlFor="pw-curr"
              className="block text-xs font-medium text-slate-700"
            >
              Current Password
            </label>
            <input
              id="pw-curr"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="pw-new"
              className="block text-xs font-medium text-slate-700"
            >
              New Password (min 8 chars)
            </label>
            <input
              id="pw-new"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="pw-conf"
              className="block text-xs font-medium text-slate-700"
            >
              Confirm New Password
            </label>
            <input
              id="pw-conf"
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={pwLoading}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {pwLoading ? 'Updating…' : 'Update Password'}
          </button>
        </div>
      </form>

      {/* Hospital Admin Configuration */}
      {isAdmin && form && (
        <form
          onSubmit={(e) => void handleSaveAdminSettings(e, true)}
          className="space-y-6"
        >
          {/* Yellow banner until admin saves their venue */}
          {!form.geofenceConfiguredByAdmin && (
            <div
              role="status"
              className="flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs font-semibold text-amber-900"
            >
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
              <span>
                Geofence not yet set to your venue — default Bengaluru
                coordinates are active. Click &ldquo;Use my current location as
                hospital centre&rdquo; or save your coordinates below.
              </span>
            </div>
          )}

          {/* Hospital & Geofence Settings */}
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-slate-900">
                Hospital &amp; Attendance Geofence
              </h2>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleCheckMyLocation(false)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Check my device distance
                </button>
                <button
                  type="button"
                  onClick={() => handleCheckMyLocation(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                >
                  <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Use my current location as hospital centre</span>
                </button>
              </div>
            </div>

            {locStatus && (
              <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                {locStatus}
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="sm:col-span-2 lg:col-span-3">
                <label
                  htmlFor="set-hosp-name"
                  className="block text-xs font-medium text-slate-700"
                >
                  Hospital Name
                </label>
                <input
                  id="set-hosp-name"
                  type="text"
                  required
                  value={form.hospitalName}
                  onChange={(e) =>
                    setForm({ ...form, hospitalName: e.target.value })
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="set-lat"
                  className="block text-xs font-medium text-slate-700"
                >
                  Centre Latitude
                </label>
                <input
                  id="set-lat"
                  type="number"
                  step="0.000001"
                  required
                  value={form.geofenceLat}
                  onChange={(e) =>
                    setForm({ ...form, geofenceLat: Number(e.target.value) })
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="set-lng"
                  className="block text-xs font-medium text-slate-700"
                >
                  Centre Longitude
                </label>
                <input
                  id="set-lng"
                  type="number"
                  step="0.000001"
                  required
                  value={form.geofenceLng}
                  onChange={(e) =>
                    setForm({ ...form, geofenceLng: Number(e.target.value) })
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="set-radius"
                  className="block text-xs font-medium text-slate-700"
                >
                  Geofence Radius (metres)
                </label>
                <input
                  id="set-radius"
                  type="number"
                  min={20}
                  required
                  value={form.geofenceRadiusMeters}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      geofenceRadiusMeters: Number(e.target.value),
                    })
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="set-acc"
                  className="block text-xs font-medium text-slate-700"
                >
                  Max GPS Accuracy (metres)
                </label>
                <input
                  id="set-acc"
                  type="number"
                  min={5}
                  required
                  value={form.maxGpsAccuracyMeters}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      maxGpsAccuracyMeters: Number(e.target.value),
                    })
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="set-qr-refresh"
                  className="block text-xs font-medium text-slate-700"
                >
                  QR Refresh Seconds (30–60)
                </label>
                <input
                  id="set-qr-refresh"
                  type="number"
                  min={30}
                  max={60}
                  required
                  value={form.qrRefreshSeconds}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      qrRefreshSeconds: Number(e.target.value),
                    })
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
                />
              </div>
            </div>
          </section>

          {/* Shift & Workload Rules */}
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-semibold text-slate-900">
              Rest, Weekly Hours &amp; Workload Formula Weights
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="set-rest"
                  className="block text-xs font-medium text-slate-700"
                >
                  Minimum Rest (hours)
                </label>
                <input
                  id="set-rest"
                  type="number"
                  min={4}
                  required
                  value={form.minRestHours}
                  onChange={(e) =>
                    setForm({ ...form, minRestHours: Number(e.target.value) })
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="set-max-hrs"
                  className="block text-xs font-medium text-slate-700"
                >
                  Max Weekly Hours
                </label>
                <input
                  id="set-max-hrs"
                  type="number"
                  min={20}
                  required
                  value={form.maxWeeklyHours}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      maxWeeklyHours: Number(e.target.value),
                    })
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="w-consec"
                  className="block text-xs font-medium text-slate-700"
                >
                  +Pts / Consecutive Day (&gt;3)
                </label>
                <input
                  id="w-consec"
                  type="number"
                  min={0}
                  value={form.workloadWeights.pointsPerExtraConsecutiveDay}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      workloadWeights: {
                        ...form.workloadWeights,
                        pointsPerExtraConsecutiveDay: Number(e.target.value),
                      },
                    })
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="w-night"
                  className="block text-xs font-medium text-slate-700"
                >
                  +Pts / Night Shift (7d)
                </label>
                <input
                  id="w-night"
                  type="number"
                  min={0}
                  value={form.workloadWeights.pointsPerNightShift7d}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      workloadWeights: {
                        ...form.workloadWeights,
                        pointsPerNightShift7d: Number(e.target.value),
                      },
                    })
                  }
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
                />
              </div>
            </div>
          </section>

          {/* Auto-Schedule Minimum Staff Defaults */}
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Auto-Schedule Minimum Staff Defaults
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Default minimum staff required per shift window and role when
                generating a round-robin Auto-Schedule (Draft).
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Role</th>
                    <th className="px-3 py-2">Morning (07:00–15:00)</th>
                    <th className="px-3 py-2">Evening (15:00–23:00)</th>
                    <th className="px-3 py-2">Night (23:00–07:00)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(form.autoScheduleDefaults ?? []).map((row, idx) => (
                    <tr key={row.role}>
                      <td className="px-3 py-2.5 text-xs font-semibold text-slate-800">
                        {row.role}
                      </td>
                      {(['Morning', 'Evening', 'Night'] as const).map((win) => (
                        <td key={win} className="px-3 py-2">
                          <input
                            type="number"
                            min={0}
                            max={20}
                            aria-label={`Default minimum ${row.role} for ${win} shift`}
                            value={row[win]}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value) || 0);
                              const next = form.autoScheduleDefaults.map((r, i) =>
                                i === idx ? { ...r, [win]: val } : r
                              );
                              setForm({ ...form, autoScheduleDefaults: next });
                            }}
                            className="h-9 w-24 rounded-lg border border-slate-300 px-2.5 text-sm tabular-nums"
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Test Tools (Prototype Only, OFF by default) */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-semibold text-slate-900">
              Test tools (prototype only)
            </h2>
            <p className="text-xs text-slate-600">
              Use only when testing in browsers that block GPS permissions. QR
              token checks can never be skipped, and records saved while active
              are labelled with source = test location.
            </p>
            <div className="flex flex-wrap items-center gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={form.testToolsEnabled}
                  onChange={(e) =>
                    setForm({ ...form, testToolsEnabled: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>Use test location</span>
              </label>

              {form.testToolsEnabled && (
                <div className="flex items-center gap-4 text-sm">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="testLocationMode"
                      value="inside"
                      checked={form.testLocationMode === 'inside'}
                      onChange={() =>
                        setForm({ ...form, testLocationMode: 'inside' })
                      }
                    />
                    <span>Inside hospital</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="testLocationMode"
                      value="outside"
                      checked={form.testLocationMode === 'outside'}
                      onChange={() =>
                        setForm({ ...form, testLocationMode: 'outside' })
                      }
                    />
                    <span>Outside hospital</span>
                  </label>
                </div>
              )}
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setResetConfirmOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Reset prototype data</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? 'Saving…' : 'Save Settings'}</span>
            </button>
          </div>
        </form>
      )}

      <ConfirmDialog
        open={resetConfirmOpen}
        title="Reset prototype data?"
        description="This clears your local changes and restores the exact initial 40 employees, 20 departments, and 10 fixed CareGrid prototype scenarios without duplicates."
        confirmLabel="Reset Data"
        tone="danger"
        busy={saving}
        onConfirm={() => void handleResetPrototype()}
        onCancel={() => setResetConfirmOpen(false)}
      />
    </div>
  );
}
