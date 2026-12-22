import { SELLER_BASE } from '../config';

const TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 60_000;

/** The shop's picture as the server serves it (public, no login needed). */
export const photoUrl = (path) => `${SELLER_BASE}${path}`;

const fail = (message, status) => Object.assign(new Error(message), { status });

/**
 * One call to the seller API, the same contract as the web's laundry-seller/api.js:
 * JSON in and out, files as FormData, errors thrown with the server's message and status.
 * Every call has a timeout so a screen never waits forever. Nothing is retried here.
 */
export async function api(path, { method = 'GET', body, token, timeoutMs } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body && !isForm) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  const limit = timeoutMs ?? (isForm ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS);
  const timer = setTimeout(() => controller.abort(), limit);

  let response;
  try {
    response = await fetch(`${SELLER_BASE}${path}`, {
      method,
      headers,
      body: isForm ? body : body && JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') throw fail('The server is not responding. Try again.', 0);
    throw fail('No connection. Check your internet and try again.', 0);
  }

  let data = null;
  try {
    if (response.status === 204) return null;
    data = await response.json().catch(() => null);
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok || !data) {
    throw fail(data?.error ?? 'The server is not responding. Try again.', response.status);
  }
  return data;
}

/** A picked file as React Native's FormData expects it. */
export function fileField(file) {
  return { uri: file.uri, name: file.name || 'upload', type: file.type || 'application/octet-stream' };
}
