import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { describePosition, getPosition } from '@modules/laundry-app/api/geo.js'
import { useLiveShare } from '@modules/laundry-app/hooks/useLiveShare.js'
import { useSession } from './session.jsx'

const LocationContext = createContext(null)
const INITIAL_ACCOUNT_LOCATION = { status: 'idle', error: '', zone: null, inUse: false }

/**
 * Manages two complementary location flows for the driver:
 * 1. Live trip dispatch tracking while approved and online (`status`, `position`, `reply`).
 * 2. Auto-fetched account current location (works regardless of online/approval status).
 */
export function LocationProvider({ children }) {
  const { token, driver, request } = useSession()
  const unknown = Boolean(token) && !driver
  const [accountLocation, setAccountLocation] = useState(INITIAL_ACCOUNT_LOCATION)
  const autoFetchedRef = useRef(false)
  const fetchingRef = useRef(false)

  // After a reload, the app may open on a screen that does not load the profile.
  useEffect(() => {
    if (unknown) request('/me').catch(() => {})
  }, [unknown, request])

  useEffect(() => {
    if (!token) {
      autoFetchedRef.current = false
      setAccountLocation(INITIAL_ACCOUNT_LOCATION)
    }
  }, [token])

  const send = useCallback(
    async (position) => {
      try {
        return await request('/me/location', { method: 'POST', body: position })
      } catch (err) {
        // The office may have taken this driver offline.
        if (err.status === 409 || err.status === 403) await request('/me')
        throw err
      }
    },
    [request],
  )
  const live = useLiveShare(driver?.status === 'approved' && driver.online, send)

  const refreshAccountLocation = useCallback(async () => {
    if (!token || fetchingRef.current) return null
    fetchingRef.current = true
    setAccountLocation((s) => ({ ...s, status: 'detecting', error: '' }))
    try {
      const pos = await getPosition()
      const details = await describePosition(pos)
      const res = await request('/me/current-location', {
        method: 'POST',
        body: {
          location: pos,
          address: details.line,
          area: details.area,
          city: details.city,
          pincode: details.pincode,
        },
      })
      setAccountLocation({
        status: 'ready',
        error: '',
        zone: res.zone ?? null,
        inUse: Boolean(res.inUse),
      })
      return res
    } catch (err) {
      setAccountLocation((s) => ({
        ...s,
        status: 'error',
        error: err.message,
      }))
      return null
    } finally {
      fetchingRef.current = false
    }
  }, [token, request])

  // Auto-fetch current location once the driver account loads.
  useEffect(() => {
    if (!token || !driver || autoFetchedRef.current) return
    autoFetchedRef.current = true
    refreshAccountLocation()
  }, [token, driver, refreshAccountLocation])

  const value = useMemo(
    () => ({ ...live, accountLocation, refreshAccountLocation }),
    [live, accountLocation, refreshAccountLocation],
  )

  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>
}

/** { status, position, reply: { zone, inUse }, accountLocation, refreshAccountLocation } */
export const useDriverLocation = () => useContext(LocationContext)
