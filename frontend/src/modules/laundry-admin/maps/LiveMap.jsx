import { useEffect, useRef, useState } from 'react'
import { hasMapsKey, importLibrary } from './maps.js'
import './LiveMap.css'

const DEFAULT_CENTER = { lat: 22.7533, lng: 75.8937 } // Vijay Nagar, Indore
const COLORS = { driver: '#1750d6', customer: '#e8590c', shop: '#101012', stale: '#8a8f98' }

/**
 * A map that follows moving markers: { id, position, kind, label, title }.
 * `zones` ({ id, boundary, active }) are drawn underneath. The view fits
 * everything whenever a marker or zone appears or disappears.
 */
export default function LiveMap({ markers, zones = [], className = '' }) {
  const canvas = useRef(null)
  const map = useRef(null)
  const drawn = useRef({ markers: new Map(), zones: [], fitted: '' })
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(!hasMapsKey)

  useEffect(() => {
    if (!hasMapsKey) return undefined
    let cancelled = false
    // Google calls this when it rejects the API key.
    window.gm_authFailure = () => setFailed(true)

    Promise.all([importLibrary('maps'), importLibrary('marker')])
      .then(([{ Map: GoogleMap }]) => {
        if (cancelled) return
        map.current = new GoogleMap(canvas.current, {
          center: DEFAULT_CENTER,
          zoom: 13,
          disableDefaultUI: true,
          zoomControl: true,
          clickableIcons: false,
          gestureHandling: 'cooperative',
        })
        drawn.current = { markers: new Map(), zones: [], fitted: '' }
        setReady(true)
      })
      .catch(() => !cancelled && setFailed(true))

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!ready) return
    const { Marker, Polygon, LatLngBounds, SymbolPath } = window.google.maps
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

    const wanted = new Set(markers.map((m) => m.id))
    for (const [id, marker] of store.markers) {
      if (wanted.has(id)) continue
      marker.setMap(null)
      store.markers.delete(id)
    }
    for (const { id, position, kind, label, title } of markers) {
      const marker = store.markers.get(id) ?? new Marker({ map: map.current })
      marker.setOptions({
        position,
        title,
        icon: {
          path: SymbolPath.CIRCLE,
          scale: 13,
          fillColor: COLORS[kind],
          fillOpacity: 1,
          strokeColor: '#fff',
          strokeWeight: 3,
        },
        label: label ? { text: label, color: '#fff', fontSize: '12px', fontWeight: '700' } : null,
      })
      store.markers.set(id, marker)
    }

    // Moving markers must not keep resetting the view the person chose.
    const shown = [...markers.map((m) => m.id), ...zones.map((z) => z.id)].sort().join()
    if (shown === store.fitted) return
    store.fitted = shown
    const points = [...markers.map((m) => m.position), ...zones.flatMap((z) => z.boundary)]
    if (points.length === 1) {
      map.current.setCenter(points[0])
      map.current.setZoom(15)
    } else if (points.length) {
      const bounds = new LatLngBounds()
      points.forEach((point) => bounds.extend(point))
      map.current.fitBounds(bounds, 40)
    }
  }, [ready, markers, zones])

  if (failed) return <p className="live-map__missing">The map is not available.</p>

  return (
    <div className={`live-map ${className}`}>
      <div ref={canvas} className="live-map__canvas" />
      {!ready && <p className="live-map__loading">Loading map…</p>}
    </div>
  )
}
