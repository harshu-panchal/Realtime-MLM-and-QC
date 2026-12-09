import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useSession } from './session.jsx'

const REFRESH_MS = 5000
const SELLERS_REFRESH_MS = 10000
const RequestsContext = createContext(null)

/**
 * Keeps live zone broadcast requests and seller driver invitations in sync across
 * Jobs, Requests and the TabBar badge.
 */
export function RequestsProvider({ children }) {
  const { token, driver, request } = useSession()
  const active = Boolean(token && driver?.status === 'approved' && driver?.online)
  const hasSession = Boolean(token)
  const [state, setState] = useState({ requests: [], serverNow: null, error: null, loaded: false })
  const [sellersState, setSellersState] = useState({ invitations: [], sellers: [], error: null, loaded: false })
  const latest = useRef(0)
  const latestSellers = useRef(0)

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

  const reloadSellers = useCallback(async () => {
    if (!hasSession) return
    const id = ++latestSellers.current
    try {
      const data = await request('/sellers')
      if (id === latestSellers.current) {
        setSellersState({
          invitations: data?.invitations ?? [],
          sellers: data?.sellers ?? [],
          error: null,
          loaded: true,
        })
      }
    } catch (error) {
      if (id === latestSellers.current) {
        setSellersState((s) => ({ ...s, error, loaded: true }))
      }
    }
  }, [hasSession, request])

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

  useEffect(() => {
    if (!hasSession) return undefined
    let mounted = true
    Promise.resolve().then(() => {
      if (mounted) reloadSellers()
    })
    const refresh = () => {
      if (document.visibilityState === 'visible') reloadSellers()
    }
    const timer = setInterval(refresh, SELLERS_REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      mounted = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [hasSession, driver?.id, reloadSellers])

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
        return await request(`/requests/${id}/reject`, { method: 'POST' })
      } finally {
        await reload()
      }
    },
    [request, reload],
  )

  const respondToInvite = useCallback(
    async (id, accept) => {
      const data = await request(`/sellers/${id}/${accept ? 'accept' : 'decline'}`, { method: 'POST' })
      setSellersState({
        invitations: data?.invitations ?? [],
        sellers: data?.sellers ?? [],
        error: null,
        loaded: true,
      })
      return data
    },
    [request],
  )

  const leaveSeller = useCallback(
    async (id) => {
      const data = await request(`/sellers/${id}`, { method: 'DELETE' })
      setSellersState({
        invitations: data?.invitations ?? [],
        sellers: data?.sellers ?? [],
        error: null,
        loaded: true,
      })
      return data
    },
    [request],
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
      invitations: hasSession ? sellersState.invitations : [],
      sellers: hasSession ? sellersState.sellers : [],
      sellersError: hasSession ? sellersState.error : null,
      sellersLoaded: !hasSession || sellersState.loaded,
      reloadSellers,
      respondToInvite,
      leaveSeller,
    }),
    [
      active,
      hasSession,
      state,
      sellersState,
      reload,
      acceptRequest,
      rejectRequest,
      reloadSellers,
      respondToInvite,
      leaveSeller,
    ],
  )

  return <RequestsContext.Provider value={value}>{children}</RequestsContext.Provider>
}

export const useZoneRequests = () => useContext(RequestsContext)
