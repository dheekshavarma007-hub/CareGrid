import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  MapPin,
  ScanLine,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { attendanceService } from '../services';
import type {
  AttendanceException,
  AttendanceRecord,
  Shift,
} from '../types/caregrid';
import { formatISTDate, formatISTTime } from '../utils/time';
import { StatusBadge } from '../components/StatusBadge';

type ScannerStep = 'idle' | 'scanning' | 'result';

interface GpsReading {
  lat: number;
  lng: number;
  accuracyMeters: number;
}

export function AttendanceScannerPage() {
  const { currentUser, settings, dataVersion, addToast, refreshAll } = useApp();
  const [openCheckIn, setOpenCheckIn] = useState<AttendanceRecord | null>(null);
  const [todayShift, setTodayShift] = useState<Shift | null>(null);
  const [recentRecords, setRecentRecords] = useState<AttendanceRecord[]>([]);
  const [myExceptions, setMyExceptions] = useState<AttendanceException[]>([]);
  const [loading, setLoading] = useState(true);

  const [step, setStep] = useState<ScannerStep>('idle');
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsReading, setGpsReading] = useState<GpsReading | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [backupCode, setBackupCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resultRecord, setResultRecord] = useState<AttendanceRecord | null>(null);

  // Exception form on failed result
  const [exceptionReason, setExceptionReason] = useState('');
  const [exceptionSent, setExceptionSent] = useState(false);
  const [submittingException, setSubmittingException] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanHandledRef = useRef(false);

  const loadState = useCallback(async () => {
    try {
      const state = await attendanceService.getMyAttendanceState();
      setOpenCheckIn(state.openCheckIn);
      setTodayShift(state.todayShift);
      setRecentRecords(state.recentRecords);
      setMyExceptions(state.myExceptions);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState, dataVersion]);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const requestLocationNow = useCallback((): Promise<{
    coords: GpsReading | null;
    errorMsg?: string;
  }> => {
    if (settings?.testToolsEnabled) {
      setGpsLoading(false);
      setGpsError(null);
      const mockCoords: GpsReading =
        settings.testLocationMode === 'inside'
          ? {
              lat: settings.geofenceLat,
              lng: settings.geofenceLng,
              accuracyMeters: 12,
            }
          : {
              lat: settings.geofenceLat + 0.004,
              lng: settings.geofenceLng + 0.004,
              accuracyMeters: 12,
            };
      setGpsReading(mockCoords);
      return Promise.resolve({ coords: mockCoords });
    }

    if (!navigator.geolocation) {
      const msg = 'Geolocation is not supported by this browser.';
      setGpsError(msg);
      return Promise.resolve({ coords: null, errorMsg: msg });
    }

    setGpsLoading(true);
    setGpsError(null);
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const reading: GpsReading = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyMeters: pos.coords.accuracy,
          };
          setGpsReading(reading);
          setGpsLoading(false);
          resolve({ coords: reading });
        },
        (err) => {
          const msg =
            err.code === 1
              ? 'Location permission was denied. Enable GPS access to verify attendance.'
              : `Unable to read GPS location (${err.message}).`;
          setGpsReading(null);
          setGpsError(msg);
          setGpsLoading(false);
          resolve({ coords: null, errorMsg: msg });
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
      );
    });
  }, [settings]);

  const completeVerification = useCallback(
    async (
      qrText: string,
      method: 'QR Scan' | 'Upload QR' | 'Backup Code',
      coordsOverride?: GpsReading | null,
      gpsErrOverride?: string
    ) => {
      if (verifying) return;
      setVerifying(true);
      stopCamera();
      try {
        const record = await attendanceService.verifyScan({
          qrText,
          verificationMethod: method,
          coords: coordsOverride !== undefined ? coordsOverride : gpsReading,
          gpsError: gpsErrOverride ?? gpsError ?? undefined,
        });
        setResultRecord(record);
        setExceptionReason('');
        setExceptionSent(false);
        setStep('result');
        await refreshAll();
      } catch (err) {
        addToast({
          type: 'error',
          title: 'Verification error',
          description:
            err instanceof Error ? err.message : 'Unable to verify scan.',
        });
      } finally {
        setVerifying(false);
      }
    },
    [verifying, stopCamera, gpsReading, gpsError, refreshAll, addToast]
  );

  const startCameraScanner = useCallback(
    async (coordsForScan: GpsReading | null, gpsErrMsg?: string) => {
      setCameraError(null);
      scanHandledRef.current = false;
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError(
          'Camera API is unavailable in this browser or context. Use QR image upload or the kiosk backup code below.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        streamRef.current = stream;
        setCameraActive(true);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const tick = () => {
          if (scanHandledRef.current) return;
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (
            video &&
            canvas &&
            video.readyState === video.HAVE_ENOUGH_DATA &&
            video.videoWidth > 0
          ) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(
                0,
                0,
                canvas.width,
                canvas.height
              );
              const code = jsQR(
                imgData.data,
                imgData.width,
                imgData.height,
                { inversionAttempts: 'dontInvert' }
              );
              if (code && code.data) {
                scanHandledRef.current = true;
                void completeVerification(
                  code.data,
                  'QR Scan',
                  coordsForScan,
                  gpsErrMsg
                );
                return;
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        setCameraActive(false);
        setCameraError(
          err instanceof Error
            ? `Camera unavailable (${err.message}). Upload a QR screenshot or enter the backup code below.`
            : 'Camera access blocked. Upload a QR screenshot or enter the backup code below.'
        );
      }
    },
    [completeVerification]
  );

  const handleOpenScanner = async () => {
    setResultRecord(null);
    setBackupCode('');
    setStep('scanning');
    const loc = await requestLocationNow();
    await startCameraScanner(loc.coords, loc.errorMsg);
  };

  const handleUploadQrImage = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Invalid image file.'));
        img.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to read image.');
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imageData.data, imageData.width, imageData.height);
      if (!decoded || !decoded.data) {
        addToast({
          type: 'error',
          title: 'QR not detected',
          description:
            'No CareGrid QR code could be decoded from that image. Try another screenshot or the backup code.',
        });
        return;
      }
      await completeVerification(decoded.data, 'Upload QR');
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Image upload failed',
        description: err instanceof Error ? err.message : 'Unable to decode QR.',
      });
    } finally {
      URL.revokeObjectURL(url);
      e.target.value = '';
    }
  };

  const handleBackupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backupCode.trim()) return;
    await completeVerification(backupCode.trim(), 'Backup Code');
  };

  const handleRequestException = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resultRecord) return;
    setSubmittingException(true);
    try {
      await attendanceService.submitExceptionRequest({
        attendanceRecordId: resultRecord.id,
        reason: exceptionReason,
      });
      setExceptionSent(true);
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Exception request sent',
        description: 'A manager will review your verification evidence.',
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Unable to submit exception',
        description: err instanceof Error ? err.message : 'Error',
      });
    } finally {
      setSubmittingException(false);
    }
  };

  const testBanner = settings?.testToolsEnabled ? (
    <div
      role="status"
      className="rounded-lg border border-rose-300 bg-rose-600 px-4 py-2 text-center text-xs font-bold tracking-wide text-white"
    >
      TEST LOCATION ACTIVE ({settings.testLocationMode.toUpperCase()} HOSPITAL)
      — Records saved with source = test location
    </div>
  ) : null;

  // FULL-SCREEN SCANNER OVERLAY
  if (step === 'scanning') {
    return (
      <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-slate-950 text-white">
        {testBanner && <div className="p-3">{testBanner}</div>}

        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3.5 sm:px-6">
          <div>
            <h1 className="text-base font-bold text-white">
              {openCheckIn
                ? 'Scan Kiosk QR to Check Out'
                : 'Scan Kiosk QR to Check In'}
            </h1>
            <p className="text-xs text-slate-400">
              Both QR verification and GPS geofence check must pass.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setStep('idle');
            }}
            aria-label="Close scanner"
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span>Close</span>
          </button>
        </div>

        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 p-4 sm:p-6">
          {/* Step 1: Location */}
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <MapPin className="h-5 w-5 text-teal-400" aria-hidden="true" />
                <div>
                  <p className="text-xs font-semibold text-teal-400">
                    Step 1: Location
                  </p>
                  <p className="text-sm font-medium text-white">
                    {gpsLoading
                      ? 'Reading device GPS…'
                      : settings?.testToolsEnabled
                      ? `Test Location (${settings.testLocationMode} hospital)`
                      : gpsReading
                      ? `GPS captured (accuracy ±${Math.round(
                          gpsReading.accuracyMeters
                        )}m)`
                      : gpsError ?? 'Waiting for location permission'}
                  </p>
                </div>
              </div>

              {!settings?.testToolsEnabled && (
                <button
                  type="button"
                  onClick={() => void requestLocationNow()}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                >
                  Refresh GPS
                </button>
              )}
            </div>
          </div>

          {/* Step 2: Camera Viewfinder */}
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
            <div className="mb-3 flex items-center gap-2">
              <Camera className="h-5 w-5 text-teal-400" aria-hidden="true" />
              <div>
                <p className="text-xs font-semibold text-teal-400">
                  Step 2: Scan Kiosk QR
                </p>
                <p className="text-xs text-slate-400">
                  Point your camera at the CareGrid Kiosk QR screen.
                </p>
              </div>
            </div>

            <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl border border-slate-700 bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`h-full w-full object-cover ${
                  cameraActive ? 'block' : 'hidden'
                }`}
              />
              <canvas ref={canvasRef} className="hidden" />
              {cameraActive ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="h-48 w-48 rounded-2xl border-2 border-teal-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
                </div>
              ) : (
                <div className="p-6 text-center text-xs text-slate-300">
                  {cameraError ?? 'Initialising camera viewfinder…'}
                </div>
              )}
            </div>

            {/* Two Fallbacks */}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
                <p className="text-xs font-semibold text-slate-200">
                  Fallback A: Upload a QR screenshot
                </p>
                <label className="mt-2 flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700">
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Choose QR image</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleUploadQrImage(e)}
                    className="sr-only"
                  />
                </label>
              </div>

              <form
                onSubmit={handleBackupSubmit}
                className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5"
              >
                <label
                  htmlFor="backup-code-input"
                  className="block text-xs font-semibold text-slate-200"
                >
                  Fallback B: Enter backup code
                </label>
                <div className="mt-2 flex gap-2">
                  <input
                    id="backup-code-input"
                    type="text"
                    value={backupCode}
                    onChange={(e) => setBackupCode(e.target.value)}
                    placeholder="ABCD-EFGH-..."
                    className="h-11 min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 font-mono text-xs text-white uppercase placeholder:text-slate-500 focus:border-teal-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={verifying || !backupCode.trim()}
                    className="h-11 rounded-lg bg-teal-600 px-3.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
                  >
                    {verifying ? '…' : 'Verify'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // RESULT SCREEN
  if (step === 'result' && resultRecord) {
    const failed = resultRecord.status === 'Failed Verification';
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        {testBanner}

        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs font-semibold text-teal-700">
                Attendance Verification Result
              </p>
              <h1 className="mt-1 text-xl font-bold text-slate-900">
                {currentUser?.fullName} · {resultRecord.action}
              </h1>
              <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                {formatISTDate(resultRecord.timestamp)} at{' '}
                {formatISTTime(resultRecord.timestamp)} ·{' '}
                {resultRecord.hospitalName} ({resultRecord.attendancePoint})
              </p>
            </div>
            <StatusBadge label={resultRecord.status} />
          </div>

          {/* Two separate status cards: QR status and GPS status */}
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <div
              className={`rounded-xl border p-4 ${
                resultRecord.qrPassed
                  ? 'border-emerald-200 bg-emerald-50/50'
                  : 'border-rose-200 bg-rose-50/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  QR status
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-bold ${
                    resultRecord.qrPassed ? 'text-emerald-800' : 'text-rose-800'
                  }`}
                >
                  {resultRecord.qrPassed ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{resultRecord.qrPassed ? 'Passed' : 'Failed'}</span>
                </span>
              </div>
              <p className="mt-2 text-xs text-slate-700">
                {resultRecord.qrReason}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Method: {resultRecord.verificationMethod}
              </p>
            </div>

            <div
              className={`rounded-xl border p-4 ${
                resultRecord.gpsPassed
                  ? 'border-emerald-200 bg-emerald-50/50'
                  : 'border-rose-200 bg-rose-50/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700">
                  GPS status
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-bold ${
                    resultRecord.gpsPassed ? 'text-emerald-800' : 'text-rose-800'
                  }`}
                >
                  {resultRecord.gpsPassed ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>{resultRecord.gpsPassed ? 'Passed' : 'Failed'}</span>
                </span>
              </div>
              <p className="mt-2 text-xs text-slate-700">
                {resultRecord.gpsReason}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                Distance:{' '}
                {resultRecord.gpsDistanceMeters !== null
                  ? `${resultRecord.gpsDistanceMeters}m`
                  : 'N/A'}{' '}
                · Accuracy:{' '}
                {resultRecord.gpsAccuracyMeters !== null
                  ? `${resultRecord.gpsAccuracyMeters}m`
                  : 'N/A'}{' '}
                · Source: {resultRecord.gpsSource}
              </p>
            </div>
          </div>

          {failed && !exceptionSent && (
            <form
              onSubmit={handleRequestException}
              className="mt-5 space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4"
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                <span>
                  Verification failed — Request Manager Exception Review
                </span>
              </div>
              <div>
                <label
                  htmlFor="exc-reason"
                  className="block text-xs font-medium text-slate-700"
                >
                  Explain what happened (sent to Duty Manager / Department Head)
                </label>
                <textarea
                  id="exc-reason"
                  rows={2}
                  required
                  value={exceptionReason}
                  onChange={(e) => setExceptionReason(e.target.value)}
                  placeholder="e.g. GPS drifted near entrance canopy while scanning kiosk QR."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={submittingException}
                className="rounded-lg bg-amber-700 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                {submittingException ? 'Submitting…' : 'Request Exception'}
              </button>
            </form>
          )}

          {exceptionSent && (
            <div className="mt-5 rounded-lg border border-sky-200 bg-sky-50 p-3.5 text-xs text-sky-900">
              Exception request submitted and marked Pending Review. Your
              original scan evidence has been preserved for manager review.
            </div>
          )}

          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => setStep('idle')}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Done
            </button>
            <button
              type="button"
              onClick={() => void handleOpenScanner()}
              className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              Scan Again
            </button>
          </div>
        </div>
      </div>
    );
  }

  // MAIN EMPLOYEE ATTENDANCE HUB
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {testBanner}

      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <p className="text-xs font-semibold text-teal-700">
              Current Attendance Status
            </p>
            <h1 className="mt-1 text-2xl font-bold text-slate-900">
              {openCheckIn
                ? `Checked in since ${formatISTTime(openCheckIn.timestamp)}`
                : 'Checked out'}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {todayShift
                ? `Today's shift: ${todayShift.shiftType} (${formatISTTime(
                    todayShift.startTime
                  )} – ${formatISTTime(todayShift.endTime)})`
                : 'No scheduled shift found for today (scanning will be queued as Pending Review).'}
            </p>
          </div>

          <StatusBadge
            label={openCheckIn ? 'Active' : 'Scheduled'}
            tone={openCheckIn ? 'success' : 'neutral'}
          />
        </div>

        <div className="mt-6">
          <button
            type="button"
            onClick={() => void handleOpenScanner()}
            className="flex min-h-14 w-full items-center justify-center gap-3 rounded-xl bg-teal-700 px-6 py-4 text-base font-bold text-white shadow-xs transition-colors hover:bg-teal-800 sm:w-auto"
          >
            <ScanLine className="h-5 w-5" aria-hidden="true" />
            <span>Scan to Mark Attendance</span>
          </button>
          <p className="mt-2 text-xs text-slate-500">
            The system automatically records{' '}
            <span className="font-semibold">
              {openCheckIn ? 'Check-out' : 'Check-in'}
            </span>{' '}
            based on your current status once QR and GPS pass.
          </p>
        </div>
      </div>

      {/* Recent Personal Attendance History */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-base font-semibold text-slate-900">
            My Recent Attendance History
          </h2>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading records…
          </div>
        ) : recentRecords.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No attendance events recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Point</th>
                  <th className="px-4 py-3">QR / GPS</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentRecords.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 text-xs text-slate-800 tabular-nums">
                      {formatISTDate(r.date)} · {formatISTTime(r.timestamp)}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-slate-900">
                      {r.action}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {r.attendancePoint}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      QR: {r.qrPassed ? 'Pass' : 'Fail'} · GPS:{' '}
                      {r.gpsPassed ? 'Pass' : 'Fail'} ({r.gpsSource})
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge label={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {myExceptions.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-base font-semibold text-slate-900">
              My Exception Requests
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {myExceptions.map((exc) => (
              <div
                key={exc.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs"
              >
                <div>
                  <p className="font-semibold text-slate-900">
                    {formatISTDate(exc.date)} — {exc.failureSummary}
                  </p>
                  <p className="text-slate-600">Reason: {exc.reason}</p>
                  {exc.reviewComment && (
                    <p className="text-slate-500">
                      Manager note: {exc.reviewComment}
                    </p>
                  )}
                </div>
                <StatusBadge label={exc.status} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
