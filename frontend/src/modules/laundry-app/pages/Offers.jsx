import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useStore } from '../context/store.jsx'
import { priceCart } from '../utils/utils.js'
import FlowHeader from '../components/FlowHeader.jsx'
import LoadState from '../components/LoadState.jsx'
import OfferCard from '../components/OfferCard.jsx'
import { useToast } from '../components/Toast.jsx'

const FILTERS = [
  ['all', 'All offers'],
  ['applicable', 'Applicable'],
  ['service', 'Service-specific'],
  ['special', 'Welcome & seasonal'],
]

export default function Offers() {
  const { query, navigate } = useRouter()
  const { booking, catalog, request, actions } = useStore()
  const showToast = useToast()
  const [filter, setFilter] = useState('all')
  const [codeInput, setCodeInput] = useState('')
  const [codeError, setCodeError] = useState('')
  const [applying, setApplying] = useState(false)
  const [state, setState] = useState({ data: null, error: null })

  const cart = useMemo(() => priceCart(booking.cart, catalog.services), [booking.cart, catalog.services])
  const hasCart = cart.count > 0
  const fromCheckout = query.get('from') === 'review'

  const load = useCallback(async () => {
    setState((s) => ({ ...s, error: null }))
    try {
      const params = new URLSearchParams()
      if (hasCart) {
        params.set(
          'items',
          JSON.stringify(cart.lines.map(({ id, qty }) => ({ id, qty }))),
        )
      }
      if (booking.addressId) params.set('addressId', booking.addressId)
      if (booking.shopId) params.set('shopId', booking.shopId)
      const data = await request(`/offers/available?${params}`)
      setState({ data, error: null })
    } catch (err) {
      setState({ data: null, error: err })
    }
  }, [hasCart, cart.lines, booking.addressId, booking.shopId, request])

  useEffect(() => {
    load()
  }, [load])

  const applyCode = async (rawCode) => {
    const code = rawCode.trim().toUpperCase()
    if (!code) {
      setCodeError('Enter a coupon code')
      return
    }
    setCodeError('')
    if (!hasCart) {
      actions.setBooking({ couponCode: code, removeOffer: false })
      showToast(`Code ${code} saved for your next booking`)
      navigate('/items')
      return
    }

    setApplying(true)
    try {
      const items = cart.lines.map(({ id, qty }) => ({ id, qty }))
      const res = await request('/offers/validate', {
        method: 'POST',
        body: { couponCode: code, items, addressId: booking.addressId, shopId: booking.shopId },
      })
      actions.setBooking({ couponCode: res.offer.code || code, removeOffer: false })
      showToast(`Applied ${res.offer.code || res.offer.name}!`)
      if (fromCheckout) navigate('/review', { replace: true })
    } catch (err) {
      setCodeError(err.message)
    } finally {
      setApplying(false)
    }
  }

  const handleApplyCard = async (offer) => {
    if (offer.code) {
      await applyCode(offer.code)
    } else {
      actions.setBooking({ couponCode: '', removeOffer: false })
      showToast(`${offer.name} will apply automatically`)
      if (fromCheckout) navigate('/review', { replace: true })
    }
  }

  const handleBookWithOffer = (offer) => {
    const targetCategory = offer.applicableCategories?.[0] || booking.category || 'wash-iron'
    actions.setBooking({
      category: targetCategory,
      couponCode: offer.code || '',
      removeOffer: false,
    })
    navigate('/items')
  }

  const applicable = state.data?.applicable ?? []
  const nonApplicable = state.data?.nonApplicable ?? []
  const allCombined = [...applicable, ...nonApplicable]

  const filterList = (list) =>
    list.filter((o) => {
      if (filter === 'applicable') return o.applicable
      if (filter === 'service') return !o.applyToAllServices
      if (filter === 'special') return ['welcome', 'first_booking', 'seasonal', 'buy_x_get_y', 'package_discount'].includes(o.offerType)
      return true
    })

  const visibleApplicable = filterList(applicable)
  const visibleNonApplicable = filterList(nonApplicable)

  return (
    <main className="screen">
      <FlowHeader
        title="Offers & coupons"
        subtitle={hasCart ? `${cart.count} items in basket` : 'Available promotions'}
        fallback={fromCheckout ? '/review' : '/home'}
      />

      <div className="chips" role="group" aria-label="Filter offers">
        {FILTERS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="screen__scroll">
        <form
          className="coupon-bar"
          onSubmit={(e) => {
            e.preventDefault()
            applyCode(codeInput)
          }}
        >
          <input
            type="text"
            maxLength={24}
            placeholder="Enter coupon code (e.g. LAUNDRY20)"
            value={codeInput}
            onChange={(e) => {
              setCodeInput(e.target.value.toUpperCase())
              setCodeError('')
            }}
          />
          <button type="submit" disabled={applying || !codeInput.trim()}>
            {applying ? 'Checking…' : 'Apply'}
          </button>
        </form>
        {codeError && (
          <p className="form__error" role="alert" style={{ marginTop: 8 }}>
            {codeError}
          </p>
        )}

        {!state.data ? (
          <LoadState error={state.error} onRetry={load} />
        ) : allCombined.length === 0 ? (
          <div className="empty">
            <p>No offers are active right now.</p>
          </div>
        ) : (
          <>
            {visibleApplicable.length > 0 && (
              <>
                <h2 className="section-title">
                  {hasCart ? 'Applicable for your basket' : 'Available for you'}
                </h2>
                <div className="offers-list">
                  {visibleApplicable.map((offer) => {
                    const isApplied =
                      hasCart &&
                      ((booking.couponCode && offer.code === booking.couponCode) ||
                        (!booking.couponCode && !booking.removeOffer && state.data.bestAutoOffer?.id === offer.id))
                    return (
                      <OfferCard
                        key={offer.id}
                        offer={offer}
                        hasCart={hasCart}
                        isApplied={isApplied}
                        busy={applying}
                        onApply={handleApplyCard}
                        onRemove={() => actions.setBooking({ couponCode: '', removeOffer: true })}
                        onUseAndBook={handleBookWithOffer}
                      />
                    )
                  })}
                </div>
              </>
            )}

            {visibleNonApplicable.length > 0 && (
              <>
                <h2 className="section-title">Other offers</h2>
                <div className="offers-list">
                  {visibleNonApplicable.map((offer) => (
                    <OfferCard
                      key={offer.id}
                      offer={offer}
                      hasCart={hasCart}
                      busy={applying}
                    />
                  ))}
                </div>
              </>
            )}

            {visibleApplicable.length === 0 && visibleNonApplicable.length === 0 && (
              <div className="empty">
                <p>No offers match this filter.</p>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  )
}
