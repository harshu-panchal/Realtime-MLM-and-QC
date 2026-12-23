/** Where the app talks to. Set in .env (local) and eas.json (cloud builds). */
const raw = process.env.EXPO_PUBLIC_API_BASE_URL || 'https://myrealtime.in/api';

/** The API root, always ending in /api like the web's resolveApiBaseUrl. */
export const API_BASE = (() => {
  const trimmed = raw.replace(/\/+$/, '');
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
})();

/** The driver API, as the web's laundry-driver/api/api.js builds it. */
export const DRIVER_BASE = `${API_BASE}/laundry-driver`;

/** Admin-managed terms and helpline (web: hooks/useAudienceContent.js). */
export const CONTENT_BASE = `${API_BASE}/laundry-media/content`;

export const MAPS_KEY = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY || '';
export const hasMapsKey = Boolean(MAPS_KEY);
