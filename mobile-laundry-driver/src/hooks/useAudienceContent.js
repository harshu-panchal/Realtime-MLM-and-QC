import { useCallback, useEffect, useState } from 'react';
import { CONTENT_BASE } from '../config';

const TIMEOUT_MS = 20_000;
const cache = new Map();

/** The web's hooks/useAudienceContent.js: Admin-configured Terms & Conditions and Support/Helpline. */
export function useAudienceContent(audience) {
  const [state, setState] = useState(() => ({
    data: cache.get(audience) ?? null,
    error: null,
  }));

  const reload = useCallback(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(`${CONTENT_BASE}/${audience}`, { signal: controller.signal });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) throw new Error(json?.error ?? 'Could not load policies and support');
      cache.set(audience, json);
      setState({ data: json, error: null });
    } catch (error) {
      setState((prev) => ({ data: prev.data, error }));
    } finally {
      clearTimeout(timer);
    }
  }, [audience]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { ...state, reload };
}

export const cleanTel = (phone) => String(phone || '').replace(/[^\d+]/g, '');
export const whatsappUrl = (phone) => `https://wa.me/${String(phone || '').replace(/\D/g, '')}`;
