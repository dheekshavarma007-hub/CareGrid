// Supabase Edge Function (prepared, NOT deployed or connected in prototype mode)
// Generates a rotating single-use kiosk QR token and stores ONLY its SHA-256 hash.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateToken(length = 28): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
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

  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userData.user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
    });
  }

  const { data: profile } = await supabase
    .from('staff_profiles')
    .select('id, hospital_id, roles(name)')
    .eq('auth_user_id', userData.user.id)
    .single();

  const roleName = (profile as { roles?: { name: string } } | null)?.roles?.name;
  if (!profile || (roleName !== 'Hospital Admin' && roleName !== 'Duty Manager')) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const attendancePoint =
    typeof body.attendancePoint === 'string' && body.attendancePoint.trim()
      ? body.attendancePoint.trim()
      : 'Main Entrance';

  const { data: settings } = await supabase
    .from('settings')
    .select('qr_refresh_seconds')
    .eq('hospital_id', profile.hospital_id)
    .single();

  const refreshSeconds = settings?.qr_refresh_seconds ?? 45;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + refreshSeconds * 1000).toISOString();

  // Invalidate prior active sessions at this attendance point
  await supabase
    .from('qr_sessions')
    .update({ expires_at: now.toISOString() })
    .eq('hospital_id', profile.hospital_id)
    .eq('attendance_point', attendancePoint)
    .eq('used', false)
    .gt('expires_at', now.toISOString());

  const rawToken = generateToken(28);
  const tokenHash = await sha256Hex(rawToken);

  const { data: session, error: insertErr } = await supabase
    .from('qr_sessions')
    .insert({
      hospital_id: profile.hospital_id,
      token_hash: tokenHash,
      attendance_point: attendancePoint,
      issued_at: now.toISOString(),
      expires_at: expiresAt,
      used: false,
    })
    .select()
    .single();

  if (insertErr) {
    return new Response(JSON.stringify({ error: insertErr.message }), {
      status: 500,
    });
  }

  return new Response(
    JSON.stringify({
      session,
      rawToken,
      qrPayload: `CAREGRID:${rawToken}`,
    }),
    { headers: { 'Content-Type': 'application/json' } }
  );
});
