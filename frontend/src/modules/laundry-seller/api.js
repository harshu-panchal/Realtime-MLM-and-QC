import { resolveApiBaseUrl } from '@core/api/resolveApiBaseUrl'

// Requests go through this project's API, which passes them to the laundry service.
const BASE_URL = `${resolveApiBaseUrl()}/laundry-seller`

export const photoUrl = (path) => `${BASE_URL}${path}`

export async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`
  // FormData carries files; the browser sets its content type.
  const isForm = body instanceof FormData
  if (body && !isForm) headers['Content-Type'] = 'application/json'

  const fail = (message, status) => Object.assign(new Error(message), { status })
  let response
  try {
    response = await fetch(`${BASE_URL}${path}`, { method, headers, body: isForm ? body : body && JSON.stringify(body) })
  } catch {
    throw fail('No connection. Check your internet and try again.', 0)
  }

  if (response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    throw fail(data?.error ?? 'The server is not responding. Try again.', response.status)
  }
  return data
}
