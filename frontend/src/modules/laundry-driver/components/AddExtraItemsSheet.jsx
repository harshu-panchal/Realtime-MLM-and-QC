import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSession } from '../context/session.jsx'
import { formatRupees } from '../utils/utils.js'
import Stepper from './Stepper.jsx'
import { useToast } from './Toast.jsx'

/**
 * Driver sheet opened once arrived at pickup to add extra laundry products requested on-site.
 */
export default function AddExtraItemsSheet({ jobId, onDone }) {
  const { request } = useSession()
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
      const res = await request(`/jobs/${jobId}/addons/catalog`)
      setCatalog(res.items ?? [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [jobId, request])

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
      const res = await request(`/jobs/${jobId}/addons`, {
        method: 'POST',
        body: { items: selected.map(({ id, qty }) => ({ id, qty })) },
      })
      showToast(`Added ${totalQty} extra ${totalQty === 1 ? 'item' : 'items'} (+${formatRupees(res.addedDelta)})`)
      onDone?.(res)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="addon-sheet">
      <p className="card__text">
        Add extra items the customer is handing over now. The bill and balance due update automatically.
      </p>
      <input
        type="search"
        className="addon-sheet__search"
        placeholder="Search items…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {loading ? (
        <p className="card__text">Loading items…</p>
      ) : (
        <div className="addon-sheet__list">
          {filtered.map((item) => (
            <div key={item.id} className="addon-sheet__row">
              <div>
                <strong>{item.name}</strong>
                <span>
                  {item.categoryName} · {formatRupees(item.price)}/{item.unit}
                </span>
              </div>
              <Stepper
                label={item.name}
                value={counts[item.id] ?? 0}
                min={0}
                max={99}
                onChange={(val) => setCounts((prev) => ({ ...prev, [item.id]: val }))}
              />
            </div>
          ))}
          {filtered.length === 0 && <p className="card__text">No matching items found.</p>}
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="button button--primary button--large"
        disabled={!totalQty || busy}
        onClick={submit}
      >
        {busy
          ? 'Saving…'
          : totalQty
            ? `Add ${totalQty} ${totalQty === 1 ? 'item' : 'items'} · +${formatRupees(extraSubtotal)}`
            : 'Select items to add'}
      </button>
    </div>
  )
}
