import { useCallback, useEffect, useMemo, useState } from 'react'
import { useStore } from '../context/store.jsx'
import { formatRupees } from '../utils/utils.js'
import { useToast } from './Toast.jsx'
import Stepper from './Stepper.jsx'

/**
 * Customer bottom-sheet to add extra laundry products once the pickup driver has arrived.
 */
export default function AddOnItemsSheet({ orderCode, paymentMethod, onDone }) {
  const { request } = useStore()
  const showToast = useToast()
  const [catalog, setCatalog] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [counts, setCounts] = useState({})
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await request(`/orders/${orderCode}/addons/catalog`)
      setCatalog(res.items ?? [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [orderCode, request])

  useEffect(() => {
    load()
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return catalog
    return catalog.filter(
      (item) => item.name.toLowerCase().includes(q) || (item.categoryName ?? '').toLowerCase().includes(q),
    )
  }, [catalog, search])

  const selected = useMemo(
    () =>
      catalog
        .filter((item) => (counts[item.id] ?? 0) > 0)
        .map((item) => ({ id: item.id, qty: counts[item.id], price: item.price })),
    [catalog, counts],
  )
  const totalQty = selected.reduce((sum, line) => sum + line.qty, 0)
  const extraSubtotal = selected.reduce((sum, line) => sum + line.qty * line.price, 0)

  const submit = async () => {
    if (!selected.length || busy) return
    setBusy(true)
    setError('')
    try {
      const res = await request(`/orders/${orderCode}/addons`, {
        method: 'POST',
        body: { items: selected.map(({ id, qty }) => ({ id, qty })) },
      })
      showToast(`Added ${totalQty} extra ${totalQty === 1 ? 'item' : 'items'} (+${formatRupees(res.addedDelta)})`)
      onDone?.(res.order)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="form">
      <p className="form__hint">
        Add more laundry items to hand over now.{' '}
        {paymentMethod === 'cod'
          ? 'The added amount updates your Cash on Delivery total.'
          : 'The added amount is saved as Balance Due to settle on delivery.'}
      </p>

      <input
        type="search"
        placeholder="Search items to add…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />

      {loading ? (
        <p className="muted">Loading laundry items…</p>
      ) : (
        <div className="addon-list">
          {filtered.map((item) => {
            const qty = counts[item.id] ?? 0
            return (
              <div key={item.id} className="addon-row">
                <div className="addon-row__info">
                  <strong>{item.name}</strong>
                  <p className="muted">
                    {item.categoryName} · {formatRupees(item.price)}/{item.unit}
                  </p>
                </div>
                {qty > 0 ? (
                  <Stepper
                    name={item.name}
                    qty={qty}
                    onChange={(next) =>
                      setCounts((prev) => ({
                        ...prev,
                        [item.id]: Math.max(0, Math.min(99, next)),
                      }))
                    }
                  />
                ) : (
                  <button
                    type="button"
                    className="item__add"
                    aria-label={`Add ${item.name}`}
                    onClick={() => setCounts((prev) => ({ ...prev, [item.id]: 1 }))}
                  >
                    Add
                  </button>
                )}
              </div>
            )
          })}
          {filtered.length === 0 && <p className="muted">No matching items found.</p>}
        </div>
      )}

      {error && <p className="form__error">{error}</p>}

      <button type="button" className="primary-button" disabled={!totalQty || busy} onClick={submit}>
        {busy
          ? 'Adding items…'
          : totalQty
            ? `Add ${totalQty} ${totalQty === 1 ? 'item' : 'items'} · +${formatRupees(extraSubtotal)}`
            : 'Select items to add'}
      </button>
    </div>
  )
}
