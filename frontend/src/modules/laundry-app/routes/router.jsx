import { useCallback, useEffect, useMemo } from 'react'
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom'

// Routes in these screens leave the base out: "/orders" is "/laundry/orders".
export const BASE = '/laundry'

export function useRouter() {
  const { pathname: fullPath, search } = useLocation()
  const go = useNavigate()
  const pathname = fullPath.slice(BASE.length).replace(/\/$/, '') || '/'
  const query = useMemo(() => new URLSearchParams(search), [search])

  const navigate = useCallback(
    (to, { replace = false, onUpdate } = {}) => {
      onUpdate?.()
      go(BASE + to, { replace })
    },
    [go],
  )
  const back = useCallback(
    (fallback = '/home') => {
      if (window.history.state?.idx > 0) go(-1)
      else go(BASE + fallback, { replace: true })
    },
    [go],
  )
  /** Leaves laundry for the shop's home page. */
  const exit = useCallback(() => go('/'), [go])

  return { pathname, query, navigate, back, exit }
}

export function Link({ to, transition, ...props }) {
  return <RouterLink to={BASE + to} {...props} />
}

export function Redirect({ to }) {
  const { navigate } = useRouter()
  useEffect(() => {
    navigate(to, { replace: true })
  }, [to, navigate])
  return null
}
