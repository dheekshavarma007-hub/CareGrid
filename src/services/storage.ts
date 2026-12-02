const STORAGE_KEY = 'caregrid_prototype_db_v1';
const SESSION_KEY = 'caregrid_prototype_session_v1';

let memoryDbFallback: string | null = null;
let memorySessionFallback: string | null = null;

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export function loadRawDb(): string | null {
  if (hasLocalStorage()) {
    return window.localStorage.getItem(STORAGE_KEY);
  }
  return memoryDbFallback;
}

export function saveRawDb(serialized: string): void {
  if (hasLocalStorage()) {
    window.localStorage.setItem(STORAGE_KEY, serialized);
  } else {
    memoryDbFallback = serialized;
  }
}

export function clearRawDb(): void {
  if (hasLocalStorage()) {
    window.localStorage.removeItem(STORAGE_KEY);
  } else {
    memoryDbFallback = null;
  }
}

export function loadSessionEmployeeId(): string | null {
  if (hasLocalStorage()) {
    return window.localStorage.getItem(SESSION_KEY);
  }
  return memorySessionFallback;
}

export function saveSessionEmployeeId(employeeId: string | null): void {
  if (hasLocalStorage()) {
    if (employeeId) {
      window.localStorage.setItem(SESSION_KEY, employeeId);
    } else {
      window.localStorage.removeItem(SESSION_KEY);
    }
  } else {
    memorySessionFallback = employeeId;
  }
}
