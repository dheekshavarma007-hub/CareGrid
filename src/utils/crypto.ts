function getCrypto(): Crypto {
  if (typeof globalThis !== 'undefined' && globalThis.crypto) {
    return globalThis.crypto;
  }
  throw new Error('Web Crypto API is unavailable in this environment.');
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

export async function sha256Hex(input: string): Promise<string> {
  const cryptoApi = getCrypto();
  const encoded = new TextEncoder().encode(input);
  const hashBuffer = await cryptoApi.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(hashBuffer));
}

export async function hashPassword(
  password: string,
  providedSaltHex?: string
): Promise<string> {
  const cryptoApi = getCrypto();
  const saltBytes = providedSaltHex
    ? hexToBytes(providedSaltHex)
    : cryptoApi.getRandomValues(new Uint8Array(16));
  const saltHex = bytesToHex(saltBytes);

  const keyMaterial = await cryptoApi.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );

  const derivedBits = await cryptoApi.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes as unknown as BufferSource,
      iterations: 10000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  const hashHex = bytesToHex(new Uint8Array(derivedBits));
  return `pbkdf2$${saltHex}$${hashHex}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2') {
    return false;
  }
  const [, saltHex, expectedHex] = parts;
  const computed = await hashPassword(password, saltHex);
  const computedHex = computed.split('$')[2];
  if (!computedHex || computedHex.length !== expectedHex.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < expectedHex.length; i++) {
    diff |= computedHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}

const TOKEN_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 unambiguous chars

export function generateSecureToken(length = 28): string {
  const cryptoApi = getCrypto();
  const randomBytes = cryptoApi.getRandomValues(new Uint8Array(length));
  let token = '';
  for (let i = 0; i < length; i++) {
    token += TOKEN_ALPHABET[randomBytes[i] % TOKEN_ALPHABET.length];
  }
  return token;
}

export function formatBackupCode(token: string): string {
  const clean = token.replace(/[^A-Z0-9]/gi, '').toUpperCase();
  return clean.match(/.{1,4}/g)?.join('-') ?? clean;
}

export function normalizeQrPayload(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.toUpperCase().startsWith('CAREGRID:')) {
    return trimmed.slice('CAREGRID:'.length).replace(/[-\s]/g, '').toUpperCase();
  }
  return trimmed.replace(/[-\s]/g, '').toUpperCase();
}
