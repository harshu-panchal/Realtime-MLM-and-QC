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
          key={JSON.stringify({
            billing: data.billing,
            shopCommissionRate: data.shopCommissionRate,
            commissionSettlementThreshold: data.commissionSettlementThreshold,
            payoutRequestCooldownDays: data.payoutRequestCooldownDays,
            driverOnboardingFee: data.driverOnboardingFee,
          })}
          billing={data.billing}
          shopCommissionRate={data.shopCommissionRate ?? 10}
          commissionSettlementThreshold={data.commissionSettlementThreshold ?? 0}
          payoutRequestCooldownDays={data.payoutRequestCooldownDays ?? 0}
          driverOnboardingFee={data.driverOnboardingFee ?? 0}
          roadDistance={data.roadDistance}
          busy={busy}
          onSave={save}
        />
        <Example example={data.example} gstOn={data.billing.gst.enabled} />
      </div>
    </>
  )
}

function BillingForm({
  billing,
  shopCommissionRate,
  commissionSettlementThreshold,
  payoutRequestCooldownDays,
  driverOnboardingFee,
  roadDistance,
  busy,
  onSave,
}) {
  const [values, setValues] = useState({
    ...billing,
    shopCommissionRate,
    commissionSettlementThreshold,
    payoutRequestCooldownDays,
    driverOnboardingFee,
  })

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
  /** Props for a tiered {baseFee, includedKm, perKmAfter} field at `values[group][leg][name]`. */
  const bindRate = (group, leg, name) => ({
    value: values[group][leg][name],
    onChange: (e) => {
      const { value } = e.target
      setValues((v) => ({ ...v, [group]: { ...v[group], [leg]: { ...v[group][leg], [name]: value } } }))
    },
  })
  const setShop = (changes) => setValues((v) => ({ ...v, shop: { ...v.shop, ...changes } }))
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
        <h2>Seller commission</h2>
        <p className="hint">
          Deducted from each seller&apos;s item total on completed orders. Customers pay no booking charges. You
          can also set a custom rate per shop in Sellers.
        </p>
        <div className="billing__fields">
          <label className="field billing__wide">
            General seller commission (%, up to 100)
            <input {...rate} max={100} {...bind('shopCommissionRate')} />
          </label>
          <label className="field billing__wide">
            Block new bookings once a shop owes this much (₹, 0 = never)
            <input {...rate} step="1" max={10000000} {...bind('commissionSettlementThreshold')} />
          </label>
          <label className="field billing__wide">
            Days a shop must wait between payout requests (0 = no limit)
            <input {...rate} step="1" max={365} {...bind('payoutRequestCooldownDays')} />
          </label>
        </div>
      </section>

      <TieredFeeSection
        title="Customer pickup & delivery fees"
        hint="Fee = base fee + (distance beyond the included km) × the rate after that. Takes effect only once the matching switch is on in Logistics Settings; until then customers pay ₹0."
        group="customerFee"
        bindRate={bindRate}
      />

      <TieredFeeSection
        title="Independent driver payout"
        hint="What an independent driver who takes a broadcast is paid. A seller's own driver is paid separately, from the shop's own rate card, outside the app."
        group="driverPayout"
        bindRate={bindRate}
      >
        {!(billing.shop?.lat) && (
          <div className="notice billing__notice">
            <strong>Set the shop location</strong>
            <p>A driver cannot be assigned to a trip with no measurable distance.</p>
          </div>
        )}
        <div className="billing__fields">
          <label className="field billing__wide">
            Platform commission (%, up to 50)
            <input {...rate} max={50} {...bind('commissionRate', 'driver')} />
          </label>
          <label className="field billing__wide">
            One-time onboarding fee charged to a new driver (₹, 0 = none)
            <input {...rate} step="1" max={100000} {...bind('driverOnboardingFee')} />
          </label>
        </div>
      </TieredFeeSection>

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

/** A pickup/delivery pair of {baseFee, includedKm, perKmAfter} rate cards. */
function TieredFeeSection({ title, hint, group, bindRate, children }) {
  const rate = { type: 'number', min: 0, step: '0.01', inputMode: 'decimal' }
  return (
    <section className="card block">
      <h2>{title}</h2>
      <p className="hint">{hint}</p>
      <div className="billing__fields">
        {['pickup', 'delivery'].map((leg) => (
          <div key={leg} className="billing__wide">
            <h3>{leg === 'pickup' ? 'Pickup' : 'Delivery'}</h3>
            <div className="billing__fields">
              <label className="field">
                Base fee (₹)
                <input {...rate} max={10000} {...bindRate(group, leg, 'baseFee')} />
              </label>
              <label className="field">
                Included distance (km)
                <input {...rate} max={100} {...bindRate(group, leg, 'includedKm')} />
              </label>
              <label className="field">
                Rate per km after that (₹)
                <input {...rate} max={1000} {...bindRate(group, leg, 'perKmAfter')} />
              </label>
            </div>
          </div>
        ))}
      </div>
      {children}
    </section>
  )
}

/** The fee's own line items: base fee, then the extra-km charge. */
function tieredLines(fee) {
  return [
    ['Base fee', fee.baseFee],
    [`${fee.includedKm} km included, ${fee.extraKm} extra km × ${formatRupees(fee.perKmAfter)}`, round2(fee.amount - fee.baseFee)],
  ]
}
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100

function Example({ example, gstOn }) {
  const { subtotal, km, bill, pickup, delivery, customerPickupFee, customerDeliveryFee } = example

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
        <h2>Customer fee example</h2>
        <p className="hint">A trip of {km} km. Uses the saved rules; ₹0 unless the matching switch is on.</p>
        {[
          ['Pickup fee', customerPickupFee],
          ['Delivery fee', customerDeliveryFee],
        ].map(([title, fee]) => (
          <dl key={title} className="bill">
            {tieredLines(fee).map(([label, amount]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{formatRupees(amount)}</dd>
              </div>
            ))}
            <div className="bill__total">
              <dt>{title}</dt>
              <dd>{formatRupees(fee.amount)}</dd>
            </div>
          </dl>
        ))}
      </section>

      <section className="card block">
        <h2>Driver pay example</h2>
        <p className="hint">Trips of {km} km. Uses the saved rules.</p>
        {[
          ['Pickup trip', pickup],
          ['Delivery trip', delivery],
        ].map(([title, pay]) => (
          <dl key={title} className="bill">
            {tieredLines({ baseFee: pay.baseFee, includedKm: pay.includedKm, perKmAfter: pay.perKmAfter, extraKm: round2(Math.max(0, km - pay.includedKm)), amount: pay.gross }).map(
              ([label, amount]) => (
                <div key={`${title}-${label}`}>
                  <dt>{label}</dt>
                  <dd>{formatRupees(amount)}</dd>
                </div>
              ),
            )}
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
