import { useEffect, useMemo, useRef, useState } from 'react'
import {
  hasMapsKey,
  importLibrary,
  isMapsAuthFailed,
  onMapsAuthFailure,
} from '@modules/laundry-app/api/maps.js'
import LeafletMap from '@modules/laundry-app/components/LeafletMap.jsx'
import { useDriverLocation } from '../context/location.jsx'
import { useResource } from '../hooks/useResource.js'
import { Link } from '../routes/router.jsx'
import { destinationOf, mapsUrl, toCoord } from '../utils/utils.js'
import Header from '../components/Header.jsx'
import LoadState from '../components/LoadState.jsx'
import './Navigate.css'

// The route is asked for again only after moving this far, and not too often,
// because each request to Google is billed.
const REROUTE_METRES = 150
const REROUTE_MS = 20_000
const STEP_DONE_METRES = 30

/** Google gives points as objects with either number or function coordinates. */
const toPoint = (p) => ({
  lat: typeof p.lat === 'function' ? p.lat() : p.lat,
  lng: typeof p.lng === 'function' ? p.lng() : p.lng,
})

function metresBetween(a, b) {
  const x = (b.lng - a.lng) * Math.cos(((a.lat + b.lat) * Math.PI) / 360)
  return Math.hypot(x, b.lat - a.lat) * 111_320
}

const distanceText = (metres) =>
  metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`

/** Directions to the customer, or with ?to=shop to the shop, without leaving the app. */
export default function Navigate({ jobId, toShop }) {
  const { data, error, reload } = useResource(`/jobs/${jobId}`, { interval: 10_000 })

  return (
    <main className="screen">
      <Header title="Navigation" fallback={`/jobs/${jobId}`} />
      {data ? <Directions {...data} toShop={toShop} /> : <LoadState error={error} onRetry={reload} />}
    </main>
  )
}

function useMyPosition() {
  const [state, setState] = useState({ position: null, error: '' })

  useEffect(() => {
    if (!navigator.geolocation) {
      setState({ position: null, error: 'This phone cannot share its location.' })
      return undefined
    }
    const watch = navigator.geolocation.watchPosition(
      ({ coords }) =>
        setState({ position: { lat: coords.latitude, lng: coords.longitude }, error: '' }),
      () => setState((s) => ({ ...s, error: 'Turn on location to see your route.' })),
      { enableHighAccuracy: true, maximumAge: 5000 },
    )
    return () => navigator.geolocation.clearWatch(watch)
  }, [])

  return state
}

function Directions({ job, customerLive, toShop }) {
  const shop = toShop && job.shop
  const place = shop ? { address: job.shop.address, location: job.shop } : job.customer
  const live = shop ? null : customerLive
  const point = live ?? place.location
  const pinned = Number.isFinite(point?.lat) && Number.isFinite(point?.lng)
  // Without a pin, Google looks up the written address.
  const destination = useMemo(
    () =>
      pinned
        ? { lat: point.lat, lng: point.lng }
        : shop
          ? place.address
          : destinationOf(place),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pinned, point?.lat, point?.lng, shop, place.address, place.area],
  )

  const { position: driverLive } = useDriverLocation() ?? {}
  const geo = useMyPosition()
  const position = geo.position ?? toCoord(driverLive)
  const locationError = position ? '' : geo.error
  const canvas = useRef(null)
  const map = useRef(null)
  const drawn = useRef({})
  const asked = useRef(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(!hasMapsKey || isMapsAuthFailed())
  const [route, setRoute] = useState(null)
  const [step, setStep] = useState(0)
  const [following, setFollowing] = useState(true)

  useEffect(() => {
    if (!hasMapsKey || isMapsAuthFailed()) return undefined
    let cancelled = false
    const unsubscribe = onMapsAuthFailure(() => {
      if (!cancelled) setFailed(true)
    })
    importLibrary('maps')
      .then(({ Map: GoogleMap }) => {
        if (cancelled || isMapsAuthFailed() || !canvas.current) return
        map.current = new GoogleMap(canvas.current, {
          center: pinned ? { lat: point.lat, lng: point.lng } : { lat: 22.7533, lng: 75.8937 },
          zoom: 16,
          disableDefaultUI: true,
          clickableIcons: false,
          gestureHandling: 'greedy',
        })
        map.current.addListener('dragstart', () => setFollowing(false))
        drawn.current = {}
        setReady(true)
      })
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
      unsubscribe()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Ask for a route at the start, then as the driver or the destination moves.
  useEffect(() => {
    if (!ready || !position) return
    const last = asked.current
    const target = JSON.stringify(destination)
    if (
      last &&
      (Date.now() - last.at < REROUTE_MS ||
        (last.target === target && metresBetween(last.origin, position) < REROUTE_METRES))
    ) {
      return
    }
    const request = { at: Date.now(), origin: position, target }
    asked.current = request

    importLibrary('routes')
      .then(({ Route }) =>
        Route.computeRoutes({
          origin: position,
          destination,
          travelMode: 'DRIVING',
          fields: ['path', 'distanceMeters', 'durationMillis', 'legs'],
        }),
      )
      .then(({ routes }) => {
        if (asked.current !== request) return
        if (!routes?.length) throw new Error('No route found')
        setRoute(routes[0])
        setStep(0)
      })
      .catch((err) => {
        console.warn('Route request failed', err)
        // An old route is still useful if only a refresh failed.
        if (asked.current === request) setRoute((current) => current ?? false)
      })
  }, [ready, position, destination])

  useEffect(() => {
    if (!ready) return
    const { Marker, Polyline, SymbolPath } = window.google.maps
    const store = drawn.current
    const dot = (key, at, color, title) => {
      store[key] ??= new Marker({
        map: map.current,
        title,
        icon: {
          path: SymbolPath.CIRCLE,
          scale: 10,
          fillColor: color,
          fillOpacity: 1,
          strokeColor: '#fff',
          strokeWeight: 3,
        },
      })
      store[key].setPosition(at)
    }

    const path = route ? route.path.map(toPoint) : []
    store.line ??= new Polyline({ map: map.current, strokeColor: '#1750d6', strokeWeight: 6 })
    store.line.setPath(path)

    const end = pinned ? destination : path.at(-1)
    if (end) dot('end', end, '#e8590c', 'Destination')
    if (position) dot('me', position, '#1750d6', 'You')
    if (following && (position || end)) map.current.panTo(position ?? end)
  }, [ready, route, position, destination, pinned, following])

  const steps = route ? (route.legs?.[0]?.steps ?? []) : []

  // Move on to the next instruction once this step's end is reached.
  useEffect(() => {
    const end = steps[step]?.endLocation
    if (position && end && step < steps.length - 1) {
      if (metresBetween(position, toPoint(end)) < STEP_DONE_METRES) setStep(step + 1)
    }
  }, [position, steps, step])

  const turn = steps[step + 1] ?? steps[step]
  const turnAt = steps[step]?.endLocation
  const minutes = route ? Math.max(1, Math.round(route.durationMillis / 60_000)) : 0

  const targetPoint = pinned ? { lat: point.lat, lng: point.lng } : null
  const originCounterpoint = toShop
    ? toCoord(customerLive ?? job.customer?.location)
    : toCoord(job.shop)
  const showFallback = failed || route === false

  const fallbackMarkers = [
    targetPoint && {
      id: 'dest',
      position: targetPoint,
      kind: shop ? 'shop' : 'customer',
      label: shop ? 'S' : 'C',
      title: shop ? job.shop.name : job.customer.name,
    },
    originCounterpoint && {
      id: 'origin',
      position: originCounterpoint,
      kind: shop ? 'customer' : 'shop',
      label: shop ? 'C' : 'S',
      title: shop ? job.customer.name : job.shop.name,
    },
    position && {
      id: 'me',
      position,
      kind: 'driver',
      label: 'You',
      title: 'You',
    },
  ].filter(Boolean)

  const fallbackRoutes = [
    position && targetPoint && { id: 'approach', points: [position, targetPoint], color: '#1750d6', weight: 4 },
    originCounterpoint &&
      targetPoint && {
        id: 'trip',
        points: [originCounterpoint, targetPoint],
        color: '#0a55f0',
        weight: 3,
        dashed: true,
      },
  ].filter(Boolean)

  const approxMetres = position && targetPoint ? metresBetween(position, targetPoint) : null
  const approxMinutes = approxMetres != null ? Math.max(1, Math.round(approxMetres / 450)) : null

  return (
    <div className="navigate">
      {turn?.instructions && (
        <div className="navigate__turn" role="status">
          {position && turnAt && <strong>{distanceText(metresBetween(position, toPoint(turnAt)))}</strong>}
          <span>{turn.instructions}</span>
        </div>
      )}

      <div className="navigate__map">
        {showFallback ? (
          <LeafletMap
            markers={fallbackMarkers}
            routes={fallbackRoutes}
            follow={following ? (position ?? targetPoint ?? originCounterpoint) : null}
            onDragStart={() => setFollowing(false)}
          />
        ) : (
          <div ref={canvas} className="navigate__canvas" />
        )}
        {!following && (
          <button type="button" className="navigate__recentre" onClick={() => setFollowing(true)}>
            Re-centre
          </button>
        )}
      </div>

      <div className="navigate__info">
        {route ? (
          <p className="navigate__eta">
            <strong>{minutes} min</strong> {distanceText(route.distanceMeters)}
          </p>
        ) : approxMetres != null ? (
          <p className="navigate__eta">
            <strong>~{approxMinutes} min</strong> {distanceText(approxMetres)} straight line
          </p>
        ) : (
          <p className="navigate__eta">
            {locationError || (targetPoint ? `Showing ${shop ? 'shop' : 'customer'} location on map` : 'Open Google Maps for written address')}
          </p>
        )}
        <p className="navigate__address">
          {shop ? job.shop.name : job.customer.name} · {destinationOf(place)}
        </p>
        <div className="navigate__actions">
          <a className="button button--soft" href={mapsUrl(place, live)} target="_blank" rel="noreferrer">
            Open in Google Maps
          </a>
          {job.shop && (
            <Link
              className="button button--outline"
              to={`/jobs/${job.id}/navigate${toShop ? '' : '?to=shop'}`}
              replace
            >
              {toShop ? 'Go to customer' : 'Go to shop'}
            </Link>
          )}
        </div>
      </div>
    </div>
  )
}
