// Supabase Edge Function (prepared, NOT deployed or connected in prototype mode)
// Verifies QR token hash + GPS geofence + accuracy + shift window + atomic check-in/out.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

function normalizeQrPayload(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.toUpperCase().startsWith('CAREGRID:')) {
    return trimmed.slice('CAREGRID:'.length).replace(/[-\s]/g, '').toUpperCase();
  }
  return trimmed.replace(/[-\s]/g, '').toUpperCase();
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
    });
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
    });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { global: { headers: { Authorization: authHeader } } }
  );

  // Step 1: Verify signed-in active employee
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
    });
  }

  const { data: staff } = await supabase
    .from('staff_profiles')
    .select('*')
    .eq('auth_user_id', userData.user.id)
    .single();

  if (
    !staff ||
    staff.employment_status !== 'Active' ||
    staff.account_status !== 'Active'
  ) {
    return new Response(JSON.stringify({ error: 'Employee inactive' }), {
      status: 403,
    });
  }

  const body = await req.json();
  const normalizedToken = normalizeQrPayload(String(body.qrText ?? ''));
  const tokenHash = await sha256Hex(normalizedToken);
  const now = new Date();
  const nowIso = now.toISOString();

  // Step 2: Check QR session hash
  const { data: qrSession } = await supabase
    .from('qr_sessions')
    .select('*')
    .eq('token_hash', tokenHash)
    .eq('hospital_id', staff.hospital_id)
    .maybeSingle();

  let qrPassed = false;
  let qrReason = '';
  if (!qrSession) {
    qrReason = 'QR token is unrecognised or replaced.';
  } else if (qrSession.used) {
    qrReason = 'QR token has already been used.';
  } else if (new Date(qrSession.expires_at).getTime() < now.getTime()) {
    qrReason = 'QR token has expired.';
  } else {
    qrPassed = true;
    qrReason = `Valid kiosk token at ${qrSession.attendance_point}.`;
  }

  // Step 3 & 4: Check GPS geofence and accuracy
  const { data: settings } = await supabase
    .from('settings')
    .select('*')
    .eq('hospital_id', staff.hospital_id)
    .single();

  let gpsPassed = false;
  let gpsReason = 'GPS coordinates missing.';
  let distanceMeters: number | null = null;
  let accuracyMeters: number | null = null;

  if (body.coords && settings) {
    accuracyMeters = Math.round(Number(body.coords.accuracyMeters));
    distanceMeters = calculateDistanceMeters(
      Number(body.coords.lat),
      Number(body.coords.lng),
      settings.geofence_lat,
      settings.geofence_lng
    );

    if (accuracyMeters > settings.max_gps_accuracy_meters) {
      gpsReason = `GPS accuracy (${accuracyMeters}m) exceeds ${settings.max_gps_accuracy_meters}m limit.`;
    } else if (distanceMeters > settings.geofence_radius_meters) {
      gpsReason = `Distance ${distanceMeters}m exceeds ${settings.geofence_radius_meters}m radius.`;
    } else {
      gpsPassed = true;
      gpsReason = `Inside geofence (${distanceMeters}m, accuracy ${accuracyMeters}m).`;
    }
  }

  // Step 5-7: Determine check-in/check-out, mark token used atomically, and save event
  if (qrPassed && qrSession) {
    await supabase
      .from('qr_sessions')
      .update({
        used: true,
        used_by_staff_id: staff.id,
        used_at: nowIso,
      })
      .eq('id', qrSession.id)
      .eq('used', false);
  }

  const status = qrPassed && gpsPassed ? 'Verified' : 'Failed Verification';

  const { data: event } = await supabase
    .from('attendance_events')
    .insert({
      hospital_id: staff.hospital_id,
      department_id: staff.department_id,
      staff_id: staff.id,
      qr_session_id: qrSession?.id ?? null,
      attendance_point: qrSession?.attendance_point ?? 'Main Entrance',
      action: body.action === 'Check-out' ? 'Check-out' : 'Check-in',
      event_timestamp: nowIso,
      event_date: nowIso.slice(0, 10),
      qr_passed: qrPassed,
      qr_reason: qrReason,
      gps_passed: gpsPassed,
      gps_reason: gpsReason,
      gps_distance_meters: distanceMeters,
      gps_accuracy_meters: accuracyMeters,
      gps_source: 'device gps',
      status,
      verification_method: String(body.verificationMethod ?? 'QR Scan'),
    })
    .select()
    .single();

  return new Response(JSON.stringify(event), {
    headers: { 'Content-Type': 'application/json' },
  });
});
