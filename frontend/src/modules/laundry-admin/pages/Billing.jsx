import { useState } from 'react'
import { useAction, useResource } from '../hooks/hooks.js'
import { formatRupees } from '../utils/utils.js'
import Bill from '../components/Bill.jsx'
import ShopLocation from '../components/ShopLocation.jsx'
import { LoadState, PageHeader, Stale } from '../components/ui.jsx'

export default function Billing() {
  const { data, error, reload, replace } = useResource('/billing')
  const [run, busy] = useAction()

  if (!data) return <LoadState error={error} onRetry={reload} />

  const save = async (body) => {
    const result = await run('/billing', { method: 'PUT', body, message: 'Billing rules saved' })
    if (result) replace(result)
  }

  return (
    <>
      <PageHeader
        title="Fees, GST & commission"
        subtitle="Changes apply to new orders and new trips. Past ones keep their amounts."
      />
      <Stale error={error} />
      <div className="split">
        {/* A saved change resets the form to what the server kept. */}
        <BillingForm
          key={JSON.stringify(data.billing)}
          billing={data.billing}
          roadDistance={data.roadDistance}
          busy={busy}
          onSave={save}
        />
        <Example example={data.example} gstOn={data.billing.gst.enabled} />
      </div>
    </>
  )
}

function BillingForm({ billing, roadDistance, busy, onSave }) {
  const [values, setValues] = useState(billing)

  /** Props for an input bound to `values[group][name]`, or `values[name]`. */
  const bind = (name, group) => ({
    value: group ? values[group][name] : values[name],
    onChange: (e) => {
      const { value } = e.target
      setValues((v) =>
        group ? { ...v, [group]: { ...v[group], [name]: value } } : { ...v, [name]: value },
      )
    },
  })
  const setShop = (changes) => setValues((v) => ({ ...v, shop: { ...v.shop, ...changes } }))
  const amount = { type: 'number', min: 0, inputMode: 'numeric' }
  const rate = { type: 'number', min: 0, step: '0.01', inputMode: 'decimal' }

  return (
    <form
      className="billing"
      onSubmit={(event) => {
        event.preventDefault()
        onSave(values)
      }}
    >
      <section className="card block">
        <h2>Customer charges</h2>
        <p className="hint">Added to the item total at checkout. Use 0 to switch a charge off.</p>
        <div className="billing__fields">
          <label className="field">
            Platform fee (₹ per order)
            <input {...amount} {...bind('platformFee')} />
          </label>
          <label className="field">
            Pickup fee (₹ per order)
            <input {...amount} value={values.pickupFee ?? 0} onChange={bind('pickupFee').onChange} />
          </label>
          <label className="field">
            Delivery fee (₹ per order)
            <input {...amount} {...bind('deliveryFee')} />
          </label>
          <label className="field">
            Free delivery from item total (₹, 0 = never)
            <input {...amount} {...bind('freeDeliveryAbove')} />
          </label>
        </div>
      </section>

      <section className="card block">
        <h2>Driver pay &amp; commission</h2>
        <p className="hint">
          Trip fee = trip distance × rate per km. The driver receives the trip fee minus commission,
          and GST on that commission. Service zones can set their own rates.
        </p>
        {!(billing.driver.pickupPerKm && billing.driver.deliveryPerKm && billing.shop?.lat) && (
          <div className="notice billing__notice">
            <strong>Finish driver pay setup</strong>
            <p>
              Set both rates per km and the shop location. A driver cannot be assigned to a trip that
              has no rate or no distance.
            </p>
          </div>
        )}
        <div className="billing__fields">
          <label className="field">
            Pickup rate per km (₹)
            <input {...rate} max={1000} {...bind('pickupPerKm', 'driver')} />
          </label>
          <label className="field">
            Delivery rate per km (₹)
            <input {...rate} max={1000} {...bind('deliveryPerKm', 'driver')} />
          </label>
          <label className="field billing__wide">
            Platform commission (%, up to 50)
            <input {...rate} max={50} {...bind('commissionRate', 'driver')} />
          </label>
        </div>
      </section>

      <ShopLocation
        shop={values.shop}
        note={`Trip distance is measured one way, from here to the customer. Zones can have their own shop. ${
          roadDistance
            ? 'Google road distance is on.'
            : 'No Google server key is set, so distances are straight-line estimates between map pins.'
        }`}
        onChange={setShop}
      />

      <section className="card block">
        <h2>GST</h2>
        <p className="hint">
          Charge GST only if your business is GST registered. Confirm the rates and SAC code with your
          accountant.
        </p>
        <label className="check billing__switch">
          <input
            type="checkbox"
            checked={values.gst.enabled}
            onChange={(e) => setValues((v) => ({ ...v, gst: { ...v.gst, enabled: e.target.checked } }))}
          />
          Charge GST and issue tax invoices
        </label>
        <div className="billing__fields">
          <label className="field">
            GST on laundry services (%)
            <input {...rate} max={40} {...bind('serviceRate', 'gst')} />
          </label>
          <label className="field">
            GST on fees and commission (%)
            <input {...rate} max={40} {...bind('feeRate', 'gst')} />
          </label>
          <label className="field">
            SAC code
            <input inputMode="numeric" maxLength={8} {...bind('sac', 'gst')} />
          </label>
          <label className="field">
            GSTIN
            <input maxLength={15} autoComplete="off" placeholder="23ABCDE1234F1Z5" {...bind('gstin', 'gst')} />
          </label>
          <label className="field">
            Registered business name
            <input maxLength={100} {...bind('legalName', 'gst')} />
          </label>
          <label className="field">
            State
            <input maxLength={50} placeholder="Madhya Pradesh" {...bind('state', 'gst')} />
          </label>
          <label className="field billing__wide">
            Registered address
            <input maxLength={200} {...bind('address', 'gst')} />
          </label>
        </div>
      </section>

      <button type="submit" className="button button--blue button--block" disabled={busy}>
        Save billing rules
      </button>
    </form>
  )
}

function Example({ example, gstOn }) {
  const { subtotal, km, bill, pickup, delivery } = example

  return (
    <div>
      <section className="card block">
        <h2>Customer bill example</h2>
        <p className="hint">
          Items worth {formatRupees(subtotal)}, before any offer. Uses the saved rules.
        </p>
        <Bill bill={bill} />
        {!gstOn && <p className="hint">GST is off, so no tax is charged.</p>}
      </section>
      <section className="card block">
        <h2>Driver pay example</h2>
        <p className="hint">Trips of {km} km. Uses the saved rules.</p>
        {[
          ['Pickup trip', pickup],
          ['Delivery trip', delivery],
        ].map(([title, pay]) => (
          <dl key={title} className="bill">
            <div>
              <dt>
                {title}: {km} km × {formatRupees(pay.perKm)}
              </dt>
              <dd>{formatRupees(pay.gross)}</dd>
            </div>
            <div>
              <dt>Commission {pay.commissionRate}%</dt>
              <dd>− {formatRupees(pay.commission)}</dd>
            </div>
            {pay.commissionGst > 0 && (
              <div>
                <dt>GST {pay.commissionGstRate}% on commission</dt>
                <dd>− {formatRupees(pay.commissionGst)}</dd>
              </div>
            )}
            <div className="bill__total">
              <dt>Driver receives</dt>
              <dd>{formatRupees(pay.net)}</dd>
            </div>
          </dl>
        ))}
      </section>
    </div>
  )
}
