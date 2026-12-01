import { useCallback, useMemo } from 'react'
import { getStoredAuthToken } from '@core/utils/authStorage'
import { STORAGE_KEYS } from '@core/utils/storage'
import { api } from '../api/api.js'

/** The laundry screens use the main admin's login; there is no separate one. */
export function useSession() {
  /** An API call made as the signed-in admin. */
  const request = useCallback(
    (path, options) => api(path, { ...options, token: getStoredAuthToken(STORAGE_KEYS.AUTH_ADMIN) }),
    [],
  )
  return useMemo(() => ({ request }), [request])
}
