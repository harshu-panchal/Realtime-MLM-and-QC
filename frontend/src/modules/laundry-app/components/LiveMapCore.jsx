import { useEffect, useRef, useState } from 'react'
import { hasMapsKey, importLibrary, isMapsAuthFailed, onMapsAuthFailure } from '../api/maps.js'
import LeafletMap from './LeafletMap.jsx'

const DEFAULT_CENTER = { lat: 22.7533, lng: 75.8937 } // Vijay Nagar, Indore
const COLORS = { driver: '#1750d6', customer: '#e8590c', shop: '#101012', stale: '#8a8f98' }

/**
 * Shared map surface for the customer and driver apps: draws moving markers,
 * route polylines, and zones using Google Maps JS SDK, automatically falling
 * back to an interactive OpenStreetMap (Leaflet) view when Google is unavailable.
 */
export default function LiveMapCore({ markers = [], routes = [], zones = [], className = '' }) {
  const canvas = useRef(null)
  const map = useRef(null)
  const drawn = useRef({ markers: new Map(), routes: [], zones: [], fitted: '' })
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(!hasMapsKey || isMapsAuthFailed())

  useEffect(() => {
    if (!hasMapsKey || isMapsAuthFailed()) return undefined
    let cancelled = false
    const unsubscribe = onMapsAuthFailure(() => {
      if (!cancelled) setFailed(true)
    })

    Promise.all([importLibrary('maps'), importLibrary('marker')])
      .then(([{ Map: GoogleMap }]) => {
        if (cancelled || isMapsAuthFailed() || !canvas.current) return
        map.current = new GoogleMap(canvas.current, {
          center: DEFAULT_CENTER,
          zoom: 13,
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
          gestureHandling: 'cooperative',
        })
        drawn.current = { markers: new Map(), routes: [], zones: [], fitted: '' }
        setReady(true)
      })
      .catch(() => !cancelled && setFailed(true))

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!ready || failed || !map.current || !window.google?.maps) return
    const { Marker, Polygon, Polyline, LatLngBounds, SymbolPath } = window.google.maps
    const store = drawn.current

    store.zones.forEach((polygon) => polygon.setMap(null))
    store.zones = zones.map(
      (zone) =>
        new Polygon({
          map: map.current,
          paths: zone.boundary,
          clickable: false,
          strokeColor: zone.active ? COLORS.driver : COLORS.stale,
          strokeWeight: 2,
          fillColor: zone.active ? COLORS.driver : COLORS.stale,
          fillOpacity: 0.1,
        }),
    )

    store.routes.forEach((line) => line.setMap(null))
    store.routes = routes
      .filter((route) => Array.isArray(route.points) && route.points.length >= 2)
      .map((route) =>
        new Polyline({
          map: map.current,
          path: route.points,
          geodesic: true,
          strokeColor: route.color ?? COLORS.driver,
          strokeOpacity: route.dashed ? 0 : (route.opacity ?? 0.85),
          strokeWeight: route.weight ?? 4,
          ...(route.dashed && {
            icons: [
              {
                icon: { path: 'M 0,-1 0,1', strokeOpacity: 0.9, scale: 3 },
                offset: '0',
                repeat: '14px',
              },
            ],
          }),
        }),
      )

    const validMarkers = markers.filter(
      (m) => Number.isFinite(m?.position?.lat) && Number.isFinite(m?.position?.lng),
    )
    const wanted = new Set(validMarkers.map((m) => m.id))
    for (const [id, marker] of store.markers) {
      if (wanted.has(id)) continue
      marker.setMap(null)
      store.markers.delete(id)
    }
    for (const { id, position, kind, label, title } of validMarkers) {
      const marker = store.markers.get(id) ?? new Marker({ map: map.current })
      marker.setOptions({
        position,
        title,
        icon: {
          path: SymbolPath.CIRCLE,
          scale: 13,
          fillColor: COLORS[kind] ?? COLORS.customer,
          fillOpacity: 1,
          strokeColor: '#fff',
          strokeWeight: 3,
        },
        label: label ? { text: label, color: '#fff', fontSize: '12px', fontWeight: '700' } : null,
      })
      store.markers.set(id, marker)
    }

    // Moving markers must not keep resetting the view the person chose.
    const shown = [
      ...validMarkers.map((m) => m.id),
      ...zones.map((z) => z.id),
      ...routes.map((r) => r.id ?? ''),
    ]
      .filter(Boolean)
      .sort()
      .join()
    if (shown === store.fitted) return
    store.fitted = shown
    const points = [
      ...validMarkers.map((m) => m.position),
      ...routes.flatMap((r) => r.points ?? []),
      ...zones.flatMap((z) => z.boundary ?? []),
    ]
    if (points.length === 1) {
      map.current.setCenter(points[0])
      map.current.setZoom(15)
    } else if (points.length) {
      const bounds = new LatLngBounds()
      points.forEach((point) => bounds.extend(point))
      map.current.fitBounds(bounds, 40)
    }
  }, [ready, failed, markers, routes, zones])

  if (failed) {
    return (
      <div className={`live-map ${className}`}>
        <LeafletMap markers={markers} routes={routes} zones={zones} />
      </div>
    )
  }

  return (
    <div className={`live-map ${className}`}>
      <div ref={canvas} className="live-map__canvas" />
      {!ready && <p className="live-map__loading">Loading map…</p>}
    </div>
  )
}
