import { DRIVER_BASE } from '../config';

const TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 60_000;

/** The web's ApiError: the server's message, with the HTTP status (0 = no connection). */
export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const isFormData = (body) => typeof FormData !== 'undefined' && body instanceof FormData;

/** A downloaded file as something an <Image> can show: `{ uri, isImage }`. */
function blobToPreview(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ uri: String(reader.result), isImage: (blob.type || '').startsWith('image/') });
    reader.onerror = () => reject(new ApiError('Could not read the file', 0));
    reader.readAsDataURL(blob);
  });
}

/**
 * One call to the driver API, the same contract as the web's laundry-driver/api/api.js:
 * JSON in and out, files as FormData, errors thrown with the server's message and status.
 * Every call has a timeout so a screen never waits forever. Nothing is retried here.
 * `file: true` returns an uploaded document as `{ uri, isImage }`.
 */
export async function api(path, { method = 'GET', body, token, file = false, timeoutMs } = {}) {
  const isForm = isFormData(body);
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body && !isForm) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  const limit = timeoutMs ?? (isForm ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS);
  const timer = setTimeout(() => controller.abort(), limit);

  let response;
  try {
    response = await fetch(`${DRIVER_BASE}${path}`, {
      method,
      headers,
      body: isForm || !body ? body : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') throw new ApiError('The server is not responding. Try again.', 0);
    throw new ApiError('No connection. Check your internet and try again.', 0);
  }

  try {
    if (response.status === 204) return null;
    if (file && response.ok) return await blobToPreview(await response.blob());
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      throw new ApiError(data?.error ?? 'The server is not responding. Try again.', response.status);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/** A picked file as React Native's FormData expects it. */
export function fileField(file) {
  return { uri: file.uri, name: file.name || 'upload', type: file.type || 'application/octet-stream' };
}

/** web toFormData: every field appended; picked files become RN file parts. */
export function toFormData(fields) {
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => {
    if (value && typeof value === 'object' && value.uri) form.append(key, fileField(value));
    else form.append(key, value == null ? '' : String(value));
  });
  return form;
}
