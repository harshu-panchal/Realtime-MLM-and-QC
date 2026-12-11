import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLaundryPush } from '@core/firebase/useLaundryPush'
import { getStoredAuthToken } from '@core/utils/authStorage'
import { STORAGE_KEYS } from '@core/utils/storage'
import { api, mediaUrl } from '../api/client.js'
import { describePosition, getPosition } from '../api/geo.js'
import { useLiveShare } from '../hooks/useLiveShare.js'

const BOOKING_KEY = 'freshfold-booking'
const StoreContext = createContext(null)

const EMPTY_BOOKING = {
  category: 'wash-iron',
  cart: {},
  addressId: null,
  // The partner shop being booked; null for the general price list.
  shopId: null,
  // True once the customer picks an address, so it is not detected again.
  addressChosen: false,
  date: null,
  slot: null,
  instructions: '',
  payment: 'cod',
  couponCode: '',
  removeOffer: false,
  useWallet: false,
  // How the clothes reach the shop and come back; null until the customer chooses.
  pickupMethod: null,
  returnMethod: null,
  returnAddressId: null,
  returnSlot: null,
  // Days and times as chosen, for the review screen.
  legs: null,
}

// Storage can be blocked; the app then works until the page is closed.
function read(key) {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key, value) {
  try {
    if (value) window.localStorage.setItem(key, value)
    else window.localStorage.removeItem(key)
  } catch {
    // Ignored, see above.
  }
}

/** Each login keeps its own unfinished booking on a shared phone. */
function bookingKey(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return `${BOOKING_KEY}:${JSON.parse(atob(payload)).id}`
  } catch {
    return BOOKING_KEY
  }
}

function savedBooking(key) {
  try {
    return { ...EMPTY_BOOKING, ...JSON.parse(read(key)) }
  } catch {
    return EMPTY_BOOKING
  }
}

/** A shop's category pictures come back as a gateway path, not a loadable address. */
function withCategoryImages(catalog) {
  if (!catalog?.shopCategories) return catalog
  return {
    ...catalog,
    shopCategories: catalog.shopCategories.map((c) => (c.imageUrl ? { ...c, imageUrl: mediaUrl(c.imageUrl) } : c)),
  }
}

const SIGNED_OUT = { customer: null, catalog: null, error: null }
const INITIAL_LOCATION = { status: 'idle', error: '', zone: null, outside: false, updatedAt: null }

export function StoreProvider({ children }) {
  const [token] = useState(() => getStoredAuthToken(STORAGE_KEYS.AUTH_CUSTOMER))
  const [storageKey] = useState(() => bookingKey(token))
  const [booking, setBookingState] = useState(() => savedBooking(storageKey))
  const [account, setAccount] = useState(SIGNED_OUT)
  const [locationState, setLocationState] = useState(INITIAL_LOCATION)
  // The order whose driver is being sent this phone's position.
  const [sharing, setSharing] = useState(null)
  const autoLocatedRef = useRef(false)
  const locatingRef = useRef(false)
  // The shop chosen now, so a slower reply for an earlier one is ignored.
  const shopRef = useRef(booking.shopId)
  shopRef.current = booking.shopId

  const keepCatalog = useCallback((catalog) => {
    if ((catalog.shop?.id ?? null) === (shopRef.current ?? null)) setAccount((a) => ({ ...a, catalog }))
  }, [])

  useEffect(() => {
    write(storageKey, JSON.stringify(booking))
  }, [booking, storageKey])

  /** An API call made as the signed-in customer. */
  const request = useCallback(
    async (path, options) => {
      const data = await api(path, { ...options, token })
      if (data?.customer) {
        setAccount((a) => ({ ...a, customer: data.customer }))
      }
      return data
    },
    [token],
  )

  useLaundryPush('customer', token ? request : null)

  /** The price list of the chosen shop, or the general one. */
  const loadCatalog = useCallback(async () => {
    const { shopId } = booking
    if (shopId) {
      try {
        return withCategoryImages(await request(`/catalog?shopId=${encodeURIComponent(shopId)}`))
      } catch (err) {
        // The shop has closed since it was chosen.
        if (err.status !== 409) throw err
        setBookingState((b) => ({ ...b, shopId: null, cart: {} }))
      }
    }
    return withCategoryImages(await request('/catalog'))
    // Only a change of shop needs a different list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, booking.shopId])

  /** The profile and price list that every screen needs. */
  const reload = useCallback(async () => {
    setAccount((a) => ({ ...a, error: null }))
    try {
      const [, catalog] = await Promise.all([request('/me'), loadCatalog()])
      keepCatalog(catalog)
    } catch (error) {
      setAccount((a) => ({ ...a, error }))
    }
  }, [request, loadCatalog, keepCatalog])

  useEffect(() => {
    if (token) reload()
  }, [token, reload])

  const refreshLocation = useCallback(async () => {
    if (!token || locatingRef.current) return null
    locatingRef.current = true
    setLocationState((s) => ({ ...s, status: 'detecting', error: '' }))
    try {
      const location = await getPosition()
      const fields = await describePosition(location)
      const saved = await request('/me/addresses/current', {
        method: 'POST',
        body: { line: fields.line, area: fields.area, location },
      })
      keepCatalog(await loadCatalog())
      setLocationState({
        status: 'ready',
        error: '',
        zone: saved.zone ?? null,
        outside: Boolean(saved.outside),
        updatedAt: Date.now(),
      })
      return saved
    } catch (err) {
      setLocationState((s) => ({
        ...s,
        status: 'error',
        error: err.message,
      }))
      return null
    } finally {
      locatingRef.current = false
    }
  }, [token, request, loadCatalog, keepCatalog])

  // Auto-fetch the customer's current location once their account loads.
  useEffect(() => {
    if (!token || !account.customer || autoLocatedRef.current) return
    autoLocatedRef.current = true
    refreshLocation()
  }, [token, account.customer, refreshLocation])

  const sendPosition = useCallback(
    async (position) => {
      try {
        await request(`/orders/${sharing}/location`, { method: 'POST', body: position })
      } catch (err) {
        // The trip has ended.
        if (err.status === 409 || err.status === 404) setSharing(null)
        throw err
      }
    },
    [sharing, request],
  )
  const { status: shareStatus } = useLiveShare(Boolean(sharing), sendPosition)

  const actions = useMemo(
    () => ({
      setSharing,
      setBooking: (patch) => setBookingState((b) => ({ ...b, ...patch })),
      setQuantity: (itemId, qty) =>
        setBookingState((b) => {
          const cart = { ...b.cart, [itemId]: Math.min(Math.max(qty, 0), 99) }
          if (cart[itemId] === 0) delete cart[itemId]
          return { ...b, cart }
        }),
      // After an order the basket starts again, but at the same shop, so Home
      // keeps showing that shop's own categories.
      clearBooking: () =>
        setBookingState((b) => (b.shopId ? { ...EMPTY_BOOKING, shopId: b.shopId, category: null } : EMPTY_BOOKING)),
      // Each shop has its own items, so changing shop empties the basket.
      chooseShop: (shopId) =>
        setBookingState((b) =>
          b.shopId === shopId
            ? b
            : { ...b, shopId, cart: {}, category: null, couponCode: '', pickupMethod: null, returnMethod: null, returnSlot: null, legs: null },
        ),
      refreshLocation,
    }),
    [refreshLocation],
  )

  const value = useMemo(
    () => ({
      token,
      booking,
      locationState,
      sharing,
      shareStatus,
      ...account,
      request,
      reload,
      actions,
    }),
    [token, booking, locationState, sharing, shareStatus, account, request, reload, actions],
  )

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>
}

export const useStore = () => useContext(StoreContext)

export const useDefaultAddress = () => {
  const { customer } = useStore()
  return (
    customer.addresses.find((a) => a.id === customer.defaultAddressId) ?? customer.addresses[0] ?? null
  )
}

/** Zone, minimum order and pickup times for a saved address. */
export const useArea = (address) => {
  const { catalog } = useStore()
  return (
    catalog.areas?.[address?.id] ?? {
      zone: null,
      outside: false,
      pinned: true,
      minOrder: catalog.rules.minOrder,
      slots: catalog.slots,
    }
  )
}
