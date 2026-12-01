import { useState } from 'react'
import { useAction, useResource } from '../../hooks/hooks.js'
import { LoadState, Stale } from '../ui.jsx'

export default function OfferSettings() {
  const { data, error, reload, replace } = useResource('/offers/settings')
  const [run, busy] = useAction()

  if (!data) return <LoadState error={error} onRetry={reload} />

  const save = async (values) => {
    const res = await run('/offers/settings', {
      method: 'PUT',
      body: values,
      message: 'Offer settings saved',
    })
    if (res) replace(res)
  }

  return (
    <>
      <Stale error={error} />
      <SettingsForm
        key={JSON.stringify(data.offerSettings)}
        initial={data.offerSettings}
        busy={busy}
        onSave={save}
      />
    </>
  )
}

function SettingsForm({ initial, busy, onSave }) {
  const [values, setValues] = useState(initial)
  const set = (key, value) => setValues((v) => ({ ...v, [key]: value }))

  return (
    <form
      className="card block form offer-settings-form"
      onSubmit={(e) => {
        e.preventDefault()
        onSave(values)
      }}
    >
      <h2>Global Offer &amp; Coupon Rules</h2>
      <p className="hint">
        Controls automatic discounts, stacking rules, online reservation holds, wallet combinability, and cancellation reversals.
      </p>

      <label className="check">
        <input
          type="checkbox"
          checked={values.autoApplyEnabled}
          onChange={(e) => set('autoApplyEnabled', e.target.checked)}
        />
        Automatically apply eligible automatic offers at checkout
      </label>

      <label className="check">
        <input
          type="checkbox"
          checked={values.showIneligibleOffers}
          onChange={(e) => set('showIneligibleOffers', e.target.checked)}
        />
        Show non-applicable offers with clear eligibility reasons in customer app
      </label>

      <label className="check">
        <input
          type="checkbox"
          checked={values.allowStacking}
          onChange={(e) => set('allowStacking', e.target.checked)}
        />
        Allow coupon stacking (only stacks offers explicitly marked stackable; off by default)
      </label>

      {values.allowStacking && (
        <label className="field">
          Maximum stacked offers per booking
          <input
            type="number"
            min={1}
            max={5}
            value={values.maxStackedOffers}
            onChange={(e) => set('maxStackedOffers', Number(e.target.value))}
          />
        </label>
      )}

      <div className="offer-form-grid">
        <label className="field">
          Coupon reversal policy on cancellation
          <select
            value={values.reversalPolicyOnCancel}
            onChange={(e) => set('reversalPolicyOnCancel', e.target.value)}
          >
            <option value="before_pickup_only">Restore usage if cancelled before pickup (Recommended)</option>
            <option value="always_restore">Always restore coupon usage on cancellation</option>
            <option value="never_restore">Never restore coupon usage after booking placed</option>
          </select>
        </label>

        <label className="field">
          Online checkout coupon reservation timeout (minutes)
          <input
            type="number"
            min={1}
            max={120}
            value={values.reservationTtlMinutes}
            onChange={(e) => set('reservationTtlMinutes', Number(e.target.value))}
          />
        </label>
      </div>

      <label className="check">
        <input
          type="checkbox"
          checked={values.restoreOnRefund}
          onChange={(e) => set('restoreOnRefund', e.target.checked)}
        />
        Restore redeemed coupon on post-delivery refund (keep OFF to prevent abuse)
      </label>

      <div className="offer-form-grid">
        <label className="field">
          Max wallet deduction % on discounted orders
          <input
            type="number"
            min={0}
            max={100}
            value={values.maxWalletUsagePercent}
            onChange={(e) => set('maxWalletUsagePercent', Number(e.target.value))}
          />
        </label>
      </div>

      <label className="check">
        <input
          type="checkbox"
          checked={values.walletCombinableWithOffers}
          onChange={(e) => set('walletCombinableWithOffers', e.target.checked)}
        />
        Allow customers to combine wallet balance with offer discounts
      </label>

      <button type="submit" className="button button--blue" disabled={busy} style={{ alignSelf: 'flex-start' }}>
        Save offer settings
      </button>
    </form>
  )
}
