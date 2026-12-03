import { useCallback, useEffect, useState } from 'react'
import { resolveApiBaseUrl } from '@core/api/resolveApiBaseUrl'

const API_BASE = `${resolveApiBaseUrl()}/laundry-media/content`
const cache = new Map()

/** Loads Admin-configured Terms & Conditions and Support/Helpline for `'user'` or `'driver'`. */
export function useAudienceContent(audience) {
  const [state, setState] = useState(() => ({
    data: cache.get(audience) ?? null,
    error: null,
  }))

  const reload = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/${audience}`)
      const json = await res.json().catch(() => null)
      if (!res.ok || !json) throw new Error(json?.error ?? 'Could not load policies and support')
      cache.set(audience, json)
      setState({ data: json, error: null })
    } catch (error) {
      setState((prev) => ({ data: prev.data, error }))
    }
  }, [audience])

  useEffect(() => {
    reload()
  }, [reload])

  return { ...state, reload }
}

export const cleanTel = (phone) => String(phone || '').replace(/[^\d+]/g, '')
export const whatsappUrl = (phone) => `https://wa.me/${String(phone || '').replace(/\D/g, '')}`
