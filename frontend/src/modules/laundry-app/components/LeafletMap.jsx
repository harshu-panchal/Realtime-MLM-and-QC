import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

const DEFAULT_CENTER = [22.7533, 75.8937] // Vijay Nagar, Indore
const COLORS = { driver: '#1750d6', customer: '#e8590c', shop: '#101012', stale: '#8a8f98' }

const toLatLng = (p) => [p.lat, p.lng]

const escapeHtml = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

function makeBadgeIcon(kind, label) {
  const bg = COLORS[kind] ?? COLORS.customer
  const text = escapeHtml(label || '')
  return L.divIcon({
    className: 'live-map__leaflet-pin',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    html: `<span style="display:inline-flex;align-items:center;justify-content:center;min-width:26px;height:26px;padding:0 6px;transform:translate(-50%,-50%);border-radius:999px;background:${bg};color:#fff;border:2.5px solid #fff;box-shadow:0 2px 8px rgba(16,16,18,.34);font:700 11px/1 Inter,system-ui,sans-serif;white-space:nowrap;">${text}</span>`,
  })
}

/**
 * Interactive OpenStreetMap fallback powered by Leaflet.
 * Supports live markers, route polylines, zone polygons, and optional center-follow.
 */
export default function LeafletMap({
  markers = [],
  routes = [],
  zones = [],
  follow = null,
  onDragStart,
  className = '',
}) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const onDragStartRef = useRef(onDragStart)
  const drawnRef = useRef({ markers: new Map(), routes: [], zones: [], fitted: '' })

  useEffect(() => {
    onDragStartRef.current = onDragStart
  }, [onDragStart])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return undefined

    const map = L.map(el, {
      center: DEFAULT_CENTER,
      zoom: 14,
      zoomControl: true,
      attributionControl: false,
    })

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map)

    map.on('dragstart', () => onDragStartRef.current?.())

    mapRef.current = map
    drawnRef.current = { markers: new Map(), routes: [], zones: [], fitted: '' }

    const resize = () => map.invalidateSize({ animate: false })
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    observer?.observe(el)
    const timer = window.setTimeout(resize, 320)

    return () => {
      window.clearTimeout(timer)
      observer?.disconnect()
      map.remove()
      mapRef.current = null
      drawnRef.current = { markers: new Map(), routes: [], zones: [], fitted: '' }
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const store = drawnRef.current

    store.zones.forEach((polygon) => polygon.remove())
    store.zones = zones
      .filter((zone) => Array.isArray(zone.boundary) && zone.boundary.length > 0)
      .map((zone) =>
        L.polygon(zone.boundary.map(toLatLng), {
          interactive: false,
          color: zone.active ? COLORS.driver : COLORS.stale,
          weight: 2,
          fillColor: zone.active ? COLORS.driver : COLORS.stale,
          fillOpacity: 0.1,
        }).addTo(map),
      )

    store.routes.forEach((line) => line.remove())
    store.routes = routes
      .filter((route) => Array.isArray(route.points) && route.points.length >= 2)
      .map((route) =>
        L.polyline(route.points.map(toLatLng), {
          color: route.color ?? COLORS.driver,
          weight: route.weight ?? 4,
          opacity: route.opacity ?? 0.85,
          dashArray: route.dashed ? '6 8' : undefined,
        }).addTo(map),
      )

    const validMarkers = markers.filter(
      (m) => Number.isFinite(m?.position?.lat) && Number.isFinite(m?.position?.lng),
    )
    const wanted = new Set(validMarkers.map((m) => m.id))
    for (const [id, marker] of store.markers) {
      if (wanted.has(id)) continue
      marker.remove()
      store.markers.delete(id)
    }

    for (const { id, position, kind, label, title } of validMarkers) {
      const icon = makeBadgeIcon(kind, label)
      let marker = store.markers.get(id)
      if (!marker) {
        marker = L.marker(toLatLng(position), { icon, title: title ?? '' }).addTo(map)
        if (title) marker.bindPopup(document.createTextNode(title))
        store.markers.set(id, marker)
      } else {
        marker.setLatLng(toLatLng(position))
        marker.setIcon(icon)
        if (title) {
          if (marker.getPopup()) marker.setPopupContent(document.createTextNode(title))
          else marker.bindPopup(document.createTextNode(title))
        }
      }
    }

    const shown = [
      ...validMarkers.map((m) => m.id),
      ...zones.map((z) => z.id),
      ...routes.map((r) => r.id ?? ''),
    ]
      .filter(Boolean)
      .sort()
      .join()

    if (follow && Number.isFinite(follow.lat) && Number.isFinite(follow.lng)) {
      if (shown !== store.fitted) {
        store.fitted = shown
        const points = [
          ...validMarkers.map((m) => toLatLng(m.position)),
          ...routes.flatMap((r) => (r.points ?? []).map(toLatLng)),
        ]
        if (points.length > 1) map.fitBounds(points, { padding: [36, 36], maxZoom: 16 })
        else map.setView(toLatLng(follow), 16)
      } else {
        map.panTo(toLatLng(follow), { animate: true })
      }
      return
    }

    if (shown === store.fitted) return
    store.fitted = shown
    const points = [
      ...validMarkers.map((m) => toLatLng(m.position)),
      ...routes.flatMap((r) => (r.points ?? []).map(toLatLng)),
      ...zones.flatMap((z) => (z.boundary ?? []).map(toLatLng)),
    ]
    if (points.length === 1) {
      map.setView(points[0], 15)
    } else if (points.length > 1) {
      map.fitBounds(points, { padding: [32, 32], maxZoom: 16 })
    }
  }, [markers, routes, zones, follow])

  return <div ref={containerRef} className={`live-map__canvas ${className}`} />
}
