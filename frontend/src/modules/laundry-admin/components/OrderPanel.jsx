import { useState } from 'react'
import { useAction, useResource } from '../hooks/hooks.js'
import { dateTime, formatPhone, formatRupees, fullDay, METHODS, orderBadge, plural, STAGES } from '../utils/utils.js'
import FileViewer, { useProtectedFile } from './FileViewer.jsx'
import Modal, { ConfirmModal, FormModal } from './Modal.jsx'
import Bill from './Bill.jsx'
import InvoiceModal from './InvoiceModal.jsx'
import { Badge, LoadState } from './ui.jsx'

/** Everything about one order, with the actions an admin can take on it. */
export default function OrderPanel({ code, onChange, onClose }) {
  const { data, error, reload, replace } = useResource(`/orders/${code}`, { interval: 15_000 })
  const [run, busy] = useAction()
  const [driverId, setDriverId] = useState('')
  const [km, setKm] = useState('')
  const [dialog, setDialog] = useState(null)
  const [photo, setPhoto] = useState(null)

  if (!data) {
    return (
      <Modal title={`Order #${code}`} onClose={onClose} className="order-modal">
        <LoadState error={error} onRetry={reload} />
      </Modal>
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
  if (!order.leg) assignHint = 'A delivery driver can be assigned once it is ready for delivery.'
  else if (order.openJob?.status === 'offered') assignHint = 'Waiting for the driver to accept.'
  else if (order.openJob) assignHint = `The driver accepted this ${order.openJob.type}.`
  else if (!order.drivers.length) {
    assignHint = order.zone ? `No online driver is in ${order.zone} right now.` : 'No driver is online right now.'
  }

  const sendToNearest = () => act('dispatch', {}, 'Request sent to the nearest driver')

  const badge = orderBadge(order)

  return (
    <Modal title={`Order #${order.code}`} onClose={onClose} className="order-modal">
      <div className="order-view__summary">
        <Badge tone={badge.tone}>{badge.label}</Badge>
        <span>Placed {dateTime(order.placedAt)}</span>
        <strong>
          {formatRupees(order.total)} · {METHODS[order.method]} · {order.paid ? 'Paid' : 'Not paid'}
        </strong>
      </div>
      {error && <p className="form-error">Could not refresh. {error.message}</p>}
      {order.cancelled && order.cancelReason && <p className="notice">Cancelled: {order.cancelReason}</p>}

      <ol className="order-steps">
        {STAGES.map((label, stage) => {
          const at = stage <= order.stage ? order.stageTimes[stage] : null
          // The shop's steps sit under the stage they happen in: 2 picked up, 4 ready.
          const shopAt = stage === 2 ? order.shopReceivedAt : stage === 4 ? order.shopHandedAt : null
          return (
            <li key={label} className={stage <= order.stage ? 'is-done' : undefined}>
              <span>{label}</span>
              <small>{at ? dateTime(at) : '–'}</small>
              {at && shopAt && (
                <small>
                  {stage === 2 ? 'Shop received' : 'Shop handed over'} {dateTime(shopAt)}
                </small>
              )}
            </li>
          )
        })}
      </ol>

      <div className="order-view">
        <div className="order-view__main">
          <div className="order-view__pair">
            <Section title="Customer">
              <Facts
                rows={[
                  ['Name', order.customerName],
                  ['Phone', order.phone && formatPhone(order.phone)],
                  ['Address', [order.address, order.area].filter(Boolean).join(', ')],
                  ['Zone', order.outsideZone ? 'Outside service zones' : order.zone],
                  ['Instructions', order.instructions || 'None'],
                ]}
              />
            </Section>
            <Section title="Booking">
              <Facts
                rows={[
                  ['Service', `${order.service}, ${plural(order.pieces, 'piece')}`],
                  ['Pickup', order.schedule.pickupDay && `${fullDay(order.schedule.pickupDay)} ${order.schedule.slot}`],
                  ['Delivery', order.schedule.deliveryDay && fullDay(order.schedule.deliveryDay)],
                  ['Shop', order.shop],
                  ['Shop address', order.shopAddress],
                  ['Shop got clothes', order.shopReceivedAt && dateTime(order.shopReceivedAt)],
                  ['Shop handed over', order.shopHandedAt && dateTime(order.shopHandedAt)],
                ]}
              />
            </Section>
            {order.pickupLeg && (
              <Section title="Pickup & return">
                <Facts
                  rows={[
                    ['Status', order.statusLabel],
                    ['Pickup method', `${order.pickupLeg.label}${order.pickupLeg.fee ? ` · ₹${order.pickupLeg.fee}` : ''}`],
                    ['Pickup from', order.pickupLeg.self ? `Shop: ${order.pickupLeg.shopAddress ?? ''}` : order.pickupLeg.address],
                    ['Pickup slot', order.pickupLeg.slotLabel],
                    ['Counted at hand-over', order.pickupLeg.countedPieces && plural(order.pickupLeg.countedPieces, 'piece')],
                    ['Return method', `${order.returnLeg.label}${order.returnLeg.fee ? ` · ₹${order.returnLeg.fee}` : ''}`],
                    ['Return to', order.returnLeg.self ? `Shop: ${order.returnLeg.shopAddress ?? ''}` : order.returnLeg.address],
                    ['Return slot', order.returnLeg.slotLabel],
                    ['Return driver', order.returnAssignment && `${order.returnAssignment.state}${order.returnAssignment.escalated ? ' · escalated' : ''}`],
                    ['Balance at hand-over', order.balanceDue ? `₹${order.balanceDue}` : null],
                    [
                      'Pending change',
                      order.pendingChange &&
                        `${order.pendingChange.requestedBy} asks: ${order.pendingChange.leg} → ${order.pendingChange.toLabel}`,
                    ],
                    ['Changes made', order.changeHistory?.filter((c) => c.status === 'applied').length || null],
                  ]}
                />
              </Section>
            )}
          </div>

          <Section title="OTP and photo proof">
            <div className="order-view__pair">
              {['pickup', 'delivery'].map((type) => {
                const name = type === 'pickup' ? 'Pickup' : 'Delivery'
                const trip = order.trips.find((t) => t.type === type && t.status === 'done')
                // Stage 2 is "Picked up", 6 is "Delivered".
                const used = order.stage >= (type === 'pickup' ? 2 : 6)
                return (
                  <div key={type} className="handover">
                    <div className="handover__head">
                      <strong>{name}</strong>
                      <Badge tone={used ? 'green' : 'grey'}>{used ? 'Completed' : 'Pending'}</Badge>
                    </div>
                    <p className="handover__label">{name} OTP</p>
                    <p className="handover__otp">{order.otp[type]}</p>
                    <Proof
                      label={`${name} photo`}
                      path={order.proof[type] ? `/orders/${code}/photos/${type}` : null}
                      onOpen={setPhoto}
                    />
                    <p className="hint">
                      {trip
                        ? `By ${trip.driverName || 'driver'} on ${dateTime(trip.closedAt)}`
                        : used
                          ? 'Completed without a driver trip, so there is no photo.'
                          : 'No photo uploaded yet.'}
                    </p>
                  </div>
                )
              })}
            </div>
          </Section>

          <Section title="Items and bill">
            <div className="panel__bill">
              {order.items.length > 0 && (
                <ul className="panel__items">
                  {order.items.map((item, i) => (
                    <li key={i}>
                      <span>
                        {item.name} × {item.qty}
                      </span>
                      <span>{formatRupees(item.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <Bill bill={order.bill} />
              {order.refunded > 0 && <p className="hint">{formatRupees(order.refunded)} refunded</p>}
              {order.invoiceNumber && (
                <button type="button" className="button button--soft button--block" onClick={() => setDialog('invoice')}>
                  Invoice {order.invoiceNumber}
                </button>
              )}
            </div>
          </Section>

          <Section title="Driver trips">
            {order.trips.length === 0 && <p className="hint">No driver has been asked yet.</p>}
            <ul className="trips">
              {order.trips.map((trip) => (
                <li key={trip.id}>
                  <div className="handover__head">
                    <strong>
                      {trip.type === 'pickup' ? 'Pickup' : 'Delivery'} · {trip.driverName || 'Driver'}
                      {trip.driverPhone && ` · ${formatPhone(trip.driverPhone)}`}
                    </strong>
                    <Badge tone={TRIP_TONES[trip.status] ?? 'grey'}>{trip.status}</Badge>
                  </div>
                  <p className="hint">
                    Asked {dateTime(trip.offeredAt)}
                    {trip.acceptedAt && ` · Accepted ${dateTime(trip.acceptedAt)}`}
                    {trip.closedAt && ` · Closed ${dateTime(trip.closedAt)}`}
                    {trip.distanceKm !== null && ` · ${trip.distanceKm} km`}
                    {` · Driver pay ${formatRupees(trip.earning)}`}
                    {trip.type === 'pickup' &&
                      trip.status === 'done' &&
                      ` · ${plural(trip.bags, 'bag')}, ${plural(trip.pieces, 'piece')}, ${trip.weightKg} kg`}
                    {trip.cashStatus && ` · Cash ${trip.cashStatus.replace('_', ' ')}: ${formatRupees(trip.collected)}`}
                    {trip.missedReason && ` · ${trip.missedReason}`}
                  </p>
                </li>
              ))}
            </ul>
          </Section>
        </div>

        <aside className="panel order-view__manage" aria-label="Manage order">
          <h3>Manage order</h3>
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

          {done ? (
            <p className="hint">
              This order is {order.cancelled ? 'cancelled' : 'delivered'}. Only a refund can be recorded.
            </p>
          ) : (
            <>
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
                    {label}
                  </option>
                ))}
              </select>
            </label>
            </>
          )}

          <div className="panel__actions">
            {!done && (
              <button
                type="button"
                className="button button--danger-outline"
                disabled={busy}
                onClick={() => setDialog('cancel')}
              >
                Cancel order
              </button>
            )}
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

        </aside>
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
    </Modal>
  )
}

const TRIP_TONES = { done: 'green', assigned: 'blue', offered: 'amber', missed: 'red', declined: 'red' }

function Section({ title, children }) {
  return (
    <section className="order-view__section">
      <h3>{title}</h3>
      {children}
    </section>
  )
}

/** Label and value lines, leaving out those with no value. */
function Facts({ rows }) {
  return (
    <dl className="facts">
      {rows
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label}>
            <dt>{label}:</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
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
