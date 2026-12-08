import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useSession } from './session.jsx'

const REFRESH_MS = 5000
const RequestsContext = createContext(null)

/**
 * Keeps live zone broadcast requests in sync across Jobs, Requests and the TabBar badge
 * while the driver is approved and online.
 */
export function RequestsProvider({ children }) {
  const { token, driver, request } = useSession()
  const active = Boolean(token && driver?.status === 'approved' && driver?.online)
  const [state, setState] = useState({ requests: [], serverNow: null, error: null, loaded: false })
  const latest = useRef(0)

  const reload = useCallback(async () => {
    if (!active) return
    const id = ++latest.current
    try {
      const data = await request('/requests')
      if (id === latest.current) {
        setState({
          requests: data?.requests ?? [],
          serverNow: data?.serverNow ?? null,
          error: null,
          loaded: true,
        })
      }
    } catch (error) {
      if (id === latest.current) {
        setState((s) => ({ ...s, error, loaded: true }))
      }
    }
  }, [active, request])

  useEffect(() => {
    if (!active) return undefined
    let mounted = true
    Promise.resolve().then(() => {
      if (mounted) reload()
    })
    const refresh = () => {
      if (document.visibilityState === 'visible') reload()
    }
    const timer = setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      mounted = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [active, reload])

  const acceptRequest = useCallback(
    async (id) => {
      try {
        return await request(`/requests/${id}/accept`, { method: 'POST' })
      } finally {
        await reload()
      }
    },
    [request, reload],
  )

  const rejectRequest = useCallback(
    async (id) => {
      try {
        await request(`/requests/${id}/reject`, { method: 'POST' })
      } finally {
        await reload()
      }
    },
    [request, reload],
  )

  const value = useMemo(
    () => ({
      requests: active ? state.requests : [],
      serverNow: active ? state.serverNow : null,
      error: active ? state.error : null,
      loaded: !active || state.loaded,
      reload,
      acceptRequest,
      rejectRequest,
    }),
    [active, state, reload, acceptRequest, rejectRequest],
  )

  return <RequestsContext.Provider value={value}>{children}</RequestsContext.Provider>
}

export const useZoneRequests = () => useContext(RequestsContext)
