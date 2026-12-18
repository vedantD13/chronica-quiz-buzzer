const DEVICE_ID_KEY = 'hq_tab_device_fingerprint_v1';
const TEAM_SESSION_KEY = 'hq_team_session_v1';

function generateRandomId(byteLength = 16) {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Per-tab fingerprint stored in sessionStorage so:
 * - Page refresh in the same tab keeps the same fingerprint and session.
 * - Opening a new browser tab gets an independent identity (no cross-tab hijack or logout).
 */
export function getDeviceFingerprint() {
  try {
    let existing = sessionStorage.getItem(DEVICE_ID_KEY);
    if (!existing) {
      existing = `tab-${generateRandomId(12)}`;
      sessionStorage.setItem(DEVICE_ID_KEY, existing);
    }
    return existing;
  } catch {
    return `ephemeral-${generateRandomId(8)}`;
  }
}

export function getDeviceLabel() {
  if (typeof navigator === 'undefined') return 'Unknown Device';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone Browser';
  if (/iPad/i.test(ua)) return 'iPad Browser';
  if (/Android/i.test(ua)) return 'Android Device';
  if (/Mac/i.test(ua)) return 'Mac Desktop';
  if (/Windows/i.test(ua)) return 'Windows Desktop';
  if (/Linux/i.test(ua)) return 'Linux Browser';
  return 'Web Browser';
}

export function saveTeamSession(session) {
  try {
    sessionStorage.setItem(TEAM_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadTeamSession() {
  try {
    // Clean up any legacy shared localStorage entry from older builds
    localStorage.removeItem(TEAM_SESSION_KEY);
    const raw = sessionStorage.getItem(TEAM_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearTeamSession() {
  try {
    sessionStorage.removeItem(TEAM_SESSION_KEY);
    localStorage.removeItem(TEAM_SESSION_KEY);
  } catch {
    // Ignore
  }
}
