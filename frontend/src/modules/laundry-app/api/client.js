import { resolveApiBaseUrl } from '@core/api/resolveApiBaseUrl'
import { savedReferralCode } from '../referral.js'

// Requests go through this project's API, which checks the shop login and
// forwards them to the laundry service.
const API_URL = resolveApiBaseUrl()
const BASE_URL = `${API_URL}/laundry-app`

/** Turns a picture path from the laundry service into an address the browser can load. */
export const mediaUrl = (path) => `${API_URL}${path.replace(/^\/api\//, '/laundry-media/')}`

/** Addresses anyone may read, such as banners and policies. */
export const publicUrl = (path) => `${API_URL}/laundry-media${path}`

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

export async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  // Used only when this customer's laundry account is first created.
  const referral = savedReferralCode()
  if (referral) headers['X-Referral-Code'] = referral
  if (body) headers['Content-Type'] = 'application/json'

  let response
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body && JSON.stringify(body),
    })
  } catch {
    throw new ApiError('No connection. Check your internet and try again.', 0)
  }

  if (response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    throw new ApiError(data?.error ?? data?.message ?? 'The server is not responding. Try again.', response.status)
  }
  return data
}
