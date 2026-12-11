import { useEffect, useRef, useState } from 'react'
import { hasMapsKey, importLibrary } from '../maps/maps.js'

const DEFAULT_CENTER = { lat: 22.7533, lng: 75.8937 } // Vijay Nagar, Indore
const BLUE = '#1750d6'
const GREY = '#8a8f98'

/**
 * Draws one zone's outline. Clicking the map adds a corner, dragging a corner or
 * the middle of an edge moves it, and right-clicking a corner removes it. Other
 * zones are shown in grey for reference.
 */
export default function ZoneMap({ points, others, center, onChange }) {
  const canvas = useRef(null)
  const map = useRef(null)
  const outline = useRef(null)
  const latest = useRef({ points, others, center, onChange })
  const [status, setStatus] = useState(hasMapsKey ? 'loading' : 'failed')
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    latest.current = { points, others, center, onChange }
  })

  useEffect(() => {
    if (!hasMapsKey) return undefined
    let cancelled = false
    const listeners = []
    // Google calls this when it rejects the API key.
    window.gm_authFailure = () => setStatus('failed')

    async function setUp() {
      const { Map, Polygon } = await importLibrary('maps')
      if (cancelled) return
      const { LatLngBounds } = window.google.maps
      const start = latest.current

      map.current = new Map(canvas.current, {
        center: start.center ?? DEFAULT_CENTER,
        zoom: 13,
        disableDefaultUI: true,
        zoomControl: true,
        clickableIcons: false,
        gestureHandling: 'greedy',
        draggableCursor: 'crosshair',
      })
      start.others.forEach(
        (zone) =>
          new Polygon({
            map: map.current,
            paths: zone.boundary,
            clickable: false,
            strokeColor: GREY,
            strokeWeight: 1.5,
            fillColor: GREY,
            fillOpacity: 0.12,
          }),
      )
      outline.current = new Polygon({
        map: map.current,
        editable: true,
        strokeColor: BLUE,
        strokeWeight: 2.5,
        fillColor: BLUE,
        fillOpacity: 0.18,
      })

      const add = (event) =>
        latest.current.onChange([...latest.current.points, event.latLng.toJSON()])
      listeners.push(
        map.current.addListener('click', add),
        outline.current.addListener('click', (event) => {
          // A click on a corner or edge handle is not a new corner.
          if (event.vertex === undefined && event.edge === undefined) add(event)
        }),
        outline.current.addListener('contextmenu', (event) => {
          if (event.vertex === undefined) return
          latest.current.onChange(latest.current.points.filter((_, i) => i !== event.vertex))
        }),
      )

      const shown = start.points.length ? start.points : []
      if (shown.length > 1) {
        const bounds = new LatLngBounds()
        shown.forEach((point) => bounds.extend(point))
        map.current.fitBounds(bounds, 40)
      }
      setStatus('ready')
    }

    setUp().catch(() => !cancelled && setStatus('failed'))

    return () => {
      cancelled = true
      listeners.forEach((listener) => listener.remove())
    }
  }, [])

  // Shows the current corners and reports any that are dragged.
  useEffect(() => {
    if (status !== 'ready') return undefined
    outline.current.setPath(points)
    const path = outline.current.getPath()
    const report = () => latest.current.onChange(path.getArray().map((point) => point.toJSON()))
    const listeners = ['set_at', 'insert_at', 'remove_at'].map((name) => path.addListener(name, report))
    return () => listeners.forEach((listener) => listener.remove())
  }, [points, status])

  const search = async () => {
    const address = query.trim()
    if (!address || status !== 'ready') return
    setMessage('')
    try {
      const { Geocoder } = await importLibrary('geocoding')
      const { results } = await new Geocoder().geocode({
        address,
        componentRestrictions: { country: 'IN' },
      })
      map.current.fitBounds(results[0].geometry.viewport)
    } catch {
      setMessage('That place was not found.')
    }
  }

  if (status === 'failed') {
    return (
      <p className="notice">
        The map is not available, so zones cannot be drawn. Check the Google Maps API key.
      </p>
    )
  }

  return (
    <div className="zone-map">
      <div className="zone-map__search">
        <input
          type="search"
          className="search"
          aria-label="Find a place on the map"
          placeholder="Find an area, e.g. Vijay Nagar, Indore"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Enter searches rather than saving the zone.
            if (e.key !== 'Enter') return
            e.preventDefault()
            search()
          }}
        />
        <button type="button" className="button button--soft" onClick={search}>
          Find
        </button>
      </div>
      {message && <p className="form-error">{message}</p>}
      <div ref={canvas} className="zone-map__canvas" />
      <div className="zone-map__tools">
        <p className="hint">
          Click to add corners ({points.length} added). Drag to adjust; right-click a corner to remove
          it.
        </p>
        <button
          type="button"
          className="button button--outline button--small"
          disabled={!points.length}
          onClick={() => onChange(points.slice(0, -1))}
        >
          Undo last
        </button>
        <button
          type="button"
          className="button button--outline button--small"
          disabled={!points.length}
          onClick={() => onChange([])}
        >
          Clear
        </button>
      </div>
    </div>
  )
}
