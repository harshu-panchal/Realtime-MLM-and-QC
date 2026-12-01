import { resolveApiBaseUrl } from '@core/api/resolveApiBaseUrl'

// Requests go through this project's API, which checks the admin login and
// forwards them to the laundry service.
const API_URL = resolveApiBaseUrl()
const BASE_URL = `${API_URL}/laundry-admin`

/** Turns a picture path from the laundry service into an address the browser can load. */
export const mediaUrl = (path) => `${API_URL}${path.replace(/^\/api\//, '/laundry-media/')}`

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

/** Set `file: true` to receive a download or document as a Blob. */
export async function api(path, { method = 'GET', body, token, file = false } = {}) {
  const headers = {}
  // FormData carries files; the browser sets its content type.
  const isForm = body instanceof FormData
  if (token) headers.Authorization = `Bearer ${token}`
  if (body && !isForm) headers['Content-Type'] = 'application/json'

  let response
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: isForm ? body : body && JSON.stringify(body),
    })
  } catch {
    throw new ApiError('No connection. Check your internet and try again.', 0)
  }

  if (response.status === 204) return null
  if (file && response.ok) return response.blob()
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    throw new ApiError(data?.error ?? data?.message ?? 'The server is not responding. Try again.', response.status)
  }
  return data
}
