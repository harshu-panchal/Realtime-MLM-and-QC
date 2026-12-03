import { useState } from 'react'
import { useAction, useResource } from '../hooks/hooks.js'
import { dateTime, formatRupees, METHODS, plural, STAGES } from '../utils/utils.js'
import FileViewer, { useProtectedFile } from './FileViewer.jsx'
import { ConfirmModal, FormModal } from './Modal.jsx'
import Bill from './Bill.jsx'
import InvoiceModal from './InvoiceModal.jsx'
import { LoadState } from './ui.jsx'

/** Details and actions for the order selected in the list. */
export default function OrderPanel({ code, onChange }) {
  const { data, error, reload, replace } = useResource(`/orders/${code}`, { interval: 15_000 })
  const [run, busy] = useAction()
  const [driverId, setDriverId] = useState('')
  const [km, setKm] = useState('')
  const [dialog, setDialog] = useState(null)
  const [photo, setPhoto] = useState(null)

  if (!data) {
    return (
      <aside className="card panel">
        <LoadState error={error} onRetry={reload} />
      </aside>
    )
  }

  const { order } = data
  const done = order.cancelled || order.stage === STAGES.length - 1
  const left = order.total - order.refunded

  // The chosen driver, else the one already on the trip, else the least busy.
  const chosen = [driverId, order.openJob?.driverId, order.drivers[0]?.id].find((id) =>
    order.drivers.some((d) => d.id === id),
  )

  const act = async (action, body, message) => {
    const result = await run(`/orders/${code}/${action}`, { body, message })
    setDialog(null)
    if (result) {
      setKm('')
      replace(result)
      onChange()
    } else {
      reload()
    }
  }

  let assignHint = ''
  if (done) assignHint = 'This order is closed.'
  else if (!order.leg) assignHint = 'A delivery driver can be assigned once it is ready for delivery.'
  else if (order.openJob?.status === 'offered') assignHint = 'Waiting for the driver to accept.'
  else if (order.openJob) assignHint = `The driver accepted this ${order.openJob.type}.`
  else if (!order.drivers.length) {
    assignHint = order.zone ? `No online driver is in ${order.zone} right now.` : 'No driver is online right now.'
  }

  const sendToNearest = () => act('dispatch', {}, 'Request sent to the nearest driver')

  return (
    <aside className="card panel" aria-label={`Order ${order.code}`}>
      <div>
        <h2>#{order.code}</h2>
        <p className="panel__sub">
          {order.customerName} · {order.area}
          {order.zone && ` · Zone: ${order.zone}`}
          {order.shop && ` · Shop: ${order.shop}`}
        </p>
      </div>

      <dl className="facts">
        <div>
          <dt>Service:</dt>
          <dd>
            {order.service}, {plural(order.pieces, 'piece')}
          </dd>
        </div>
        <div>
          <dt>Payment:</dt>
          <dd>
            {METHODS[order.method]}, {formatRupees(order.total)}
            {order.refunded > 0 && ` · ${formatRupees(order.refunded)} refunded`}
          </dd>
        </div>
        <div>
          <dt>Instructions:</dt>
          <dd>{order.instructions || 'None'}</dd>
        </div>
      </dl>

      <div className="panel__bill">
        {order.items.length > 0 && (
          <ul className="panel__items">
            {order.items.map((item) => (
              <li key={item.name}>
                <span>
                  {item.name} × {item.qty}
                </span>
                <span>{formatRupees(item.amount)}</span>
              </li>
            ))}
          </ul>
        )}
        <Bill bill={order.bill} />
        {order.invoiceNumber && (
          <button
            type="button"
            className="button button--soft button--block"
            onClick={() => setDialog('invoice')}
          >
            Invoice {order.invoiceNumber}
          </button>
        )}
      </div>

      {order.refundRequest && (
        <div className="notice">
          <strong>Refund requested</strong>
          <p>{order.refundRequest.reason}</p>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => act('refund-request/reject', {}, 'Request dismissed')}
          >
            Dismiss request
          </button>
        </div>
      )}

      {order.outsideZone && !done && (
        <div className="notice">
          <strong>Outside your service zones</strong>
          <p>Assign any driver yourself. General charges and rates apply.</p>
        </div>
      )}

      {order.dispatch && !done && (
        <div className="dispatch">
          <strong>{DISPATCH_TITLES[order.dispatch.state]}</strong>
          <p className="hint">
            {order.dispatch.message}
            {order.dispatch.startAt && ` Starts ${dateTime(order.dispatch.startAt)}.`}
          </p>
          {!order.outsideZone && (
            <button
              type="button"
              className="button button--soft button--block"
              disabled={busy}
              onClick={sendToNearest}
            >
              Send to nearest driver now
            </button>
          )}
        </div>
      )}

      <label className="field">
        Assign driver
        <select
          value={chosen ?? ''}
          disabled={!order.leg || !order.drivers.length}
          onChange={(e) => setDriverId(e.target.value)}
        >
          {!order.drivers.length && <option value="">{order.zone ? 'No drivers in this zone' : 'No drivers online'}</option>}
          {order.drivers.map((driver) => (
            <option key={driver.id} value={driver.id}>
              {driver.name} · {driver.km === null ? 'location unknown' : `${driver.km} km away`} ·{' '}
              {plural(driver.jobs, 'job')}
            </option>
          ))}
        </select>
      </label>
      {order.leg && (
        <label className="field">
          Trip distance in km (optional)
          <input
            type="number"
            min={0.1}
            max={100}
            step="0.1"
            inputMode="decimal"
            placeholder="Measured automatically"
            value={km}
            onChange={(e) => setKm(e.target.value)}
          />
        </label>
      )}
      <button
        type="button"
        className="button button--blue button--block"
        // The same driver can be sent the trip again with a corrected distance.
        disabled={busy || !order.leg || !chosen || (chosen === order.openJob?.driverId && !km)}
        onClick={() => act('assign', { driverId: chosen, distanceKm: km }, 'Driver assigned')}
      >
        Assign and notify driver
      </button>
      {assignHint && <p className="hint">{assignHint}</p>}
      {order.openJob && <TripPay job={order.openJob} />}

      <label className="field">
        Update status
        <select
          value={order.stage}
          disabled={done || busy}
          onChange={(e) => {
            const stage = Number(e.target.value)
            // Delivered cannot be undone, so it is confirmed first.
            if (stage === STAGES.length - 1) setDialog('delivered')
            else act('status', { stage }, 'Status updated')
          }}
        >
          {STAGES.map((label, stage) => (
            <option key={label} value={stage}>
              {order.cancelled && stage === order.stage ? 'Cancelled' : label}
            </option>
          ))}
        </select>
      </label>

      <div className="proof">
        <h3>Pickup &amp; delivery proof</h3>
        <div>
          {['pickup', 'delivery'].map((type) => (
            <Proof
              key={type}
              label={`${type === 'pickup' ? 'Pickup' : 'Delivery'} photo`}
              path={order.proof[type] ? `/orders/${code}/photos/${type}` : null}
              onOpen={setPhoto}
            />
          ))}
        </div>
      </div>

      <div className="panel__actions">
        <button
          type="button"
          className="button button--danger-outline"
          disabled={done || busy}
          onClick={() => setDialog('cancel')}
        >
          Cancel order
        </button>
        <button
          type="button"
          className="button button--outline"
          disabled={busy || !order.paid || left < 1}
          title={order.paid ? undefined : 'No payment has been received'}
          onClick={() => setDialog('refund')}
        >
          Record refund
        </button>
      </div>

      {dialog === 'cancel' && (
        <ConfirmModal
          title={`Cancel order #${order.code}?`}
          message={
            order.paid && left > 0
              ? `${formatRupees(left)} will be returned to the customer's wallet.`
              : 'Any driver assigned to it will be released.'
          }
          confirmLabel="Cancel order"
          danger
          busy={busy}
          onConfirm={() => act('cancel', {}, 'Order cancelled')}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'delivered' && (
        <ConfirmModal
          title="Mark as delivered?"
          message={
            order.method === 'cod' && !order.paid
              ? 'This cannot be undone. The cash will stay marked as not received.'
              : 'This cannot be undone.'
          }
          confirmLabel="Mark delivered"
          busy={busy}
          onConfirm={() => act('status', { stage: STAGES.length - 1 }, 'Status updated')}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'refund' && (
        <FormModal
          title={`Refund for #${order.code}`}
          submitLabel="Add refund to wallet"
          busy={busy}
          fields={[
            { name: 'amount', label: `Amount (₹, up to ${left})`, type: 'number', min: 1, max: left, value: left },
            { name: 'reason', label: 'Reason', maxLength: 200, value: order.refundRequest?.reason ?? '' },
          ]}
          onSubmit={(values) => act('refund', values, 'Refund recorded')}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'invoice' && <InvoiceModal code={order.code} onClose={() => setDialog(null)} />}
      {photo && <FileViewer {...photo} onClose={() => setPhoto(null)} />}
    </aside>
  )
}

const DISTANCE_SOURCES = {
  road: 'Google road distance',
  estimate: 'estimate',
  admin: 'entered by admin',
}

const DISPATCH_TITLES = {
  ready: 'Finding the nearest driver',
  searching: 'Waiting for a nearby driver',
  scheduled: 'Driver search scheduled',
  manual: 'Not assigned automatically',
}

/** What the current trip pays, and the distance behind it. */
function TripPay({ job }) {
  const { pay, distanceSource } = job

  return (
    <p className="hint">
      {pay.distanceKm !== null &&
        `Distance ${pay.distanceKm} km${distanceSource ? ` (${DISTANCE_SOURCES[distanceSource]})` : ''} · `}
      Trip fee {formatRupees(pay.gross)} · Driver receives {formatRupees(pay.net)}
    </p>
  )
}

function Proof({ label, path, onOpen }) {
  const { url } = useProtectedFile(path)

  if (!path) return <span className="proof__box">{label}</span>

  return (
    <button type="button" className="proof__box proof__box--photo" onClick={() => onOpen({ title: label, path })}>
      {url ? <img src={url} alt={label} /> : label}
    </button>
  )
}
