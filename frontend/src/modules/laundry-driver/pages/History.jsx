import { useState } from 'react'
import { useSession } from '../context/session.jsx'
import { useResource } from '../hooks/useResource.js'
import { dayKey, formatRupees, historyDetail, plural, shortDate } from '../utils/utils.js'
import CountUp from '../components/CountUp.jsx'
import Icon from '../components/Icon.jsx'
import LoadState from '../components/LoadState.jsx'
import PayBreakdown from '../components/PayBreakdown.jsx'
import { useToast } from '../components/Toast.jsx'
import { Link } from '../routes/router.jsx'

export default function History() {
  const { driver, request } = useSession()
  const { data, error, reload } = useResource('/history')
  const { data: payoutData, reload: reloadPayout } = useResource('/payout', { interval: 15_000 })
  const { data: remittanceData, reload: reloadRemittance } = useResource('/remittance', { interval: 15_000 })
  const showToast = useToast()
  const [requesting, setRequesting] = useState(false)
  const [reference, setReference] = useState('')
  const [remitting, setRemitting] = useState(false)

  const requestPayout = async () => {
    setRequesting(true)
    try {
      await request('/payout', { method: 'POST' })
      showToast('Payout requested. The office will review it.')
    } catch (err) {
      showToast(err.message)
    }
    await reloadPayout()
    setRequesting(false)
  }

  const submitRemittance = async () => {
    setRemitting(true)
    try {
      await request('/remittance', { method: 'POST', body: { reference } })
      showToast('Payment reported. The office will confirm it.')
      setReference('')
    } catch (err) {
      showToast(err.message)
    }
    await reloadRemittance()
    setRemitting(false)
  }

  if (!data) {
    const pending = error?.status === 403 && driver?.status !== 'approved'
    return (
      <main className="screen">
        <div className="screen__scroll">
          <h1 className="page-title">History &amp; earnings</h1>
          {pending ? (
            <p className="banner">
              Earnings appear after admin approval. <Link to="/profile">View my documents</Link>
            </p>
          ) : (
            <LoadState error={error} onRetry={reload} />
          )}
        </div>
      </main>
    )
  }

  const { today, earnings, owed, payouts, jobsDone, onTimePercent, declined, cash, jobs } = data

  return (
    <main className="screen">
      <div className="screen__scroll stagger">
        <h1 className="page-title">History &amp; earnings</h1>

        <section className="earnings">
          <h2>Earnings this week</h2>
          <strong>
            <CountUp value={earnings.total} format={formatRupees} />
          </strong>
          <p>Last 7 days, after commission</p>
        </section>

        <section className="card earning">
          <h2>This week in detail</h2>
          <PayBreakdown
            pay={earnings}
            feeLabel={`Trip fees (${plural(earnings.jobs, 'trip')})`}
            totalLabel="Your earnings"
            total={earnings.total}
          />
        </section>

        <section className="owed">
          <div>
            <h2>Waiting to be paid</h2>
            <p>Paid by the office, outside this app</p>
          </div>
          <strong>{formatRupees(owed)}</strong>
        </section>

        {(() => {
          const pending = payoutData?.requests?.find((r) => r.status === 'pending')
          if (pending) {
            return (
              <p className="banner">
                Payout request of {formatRupees(pending.amount)} sent
                {owed > 0 && owed !== pending.amount ? ` (current unpaid balance ${formatRupees(owed)} will be settled)` : ''} — waiting for the office to approve it.
              </p>
            )
          }
          if (owed > 0) {
            return (
              <button type="button" className="button button--primary" disabled={requesting} onClick={requestPayout}>
                Request payout of {formatRupees(owed)}
              </button>
            )
          }
          return null
        })()}

        <dl className="history-stats">
          {[
            ['Jobs done', jobsDone],
            ['On time', onTimePercent, (value) => `${value}%`],
            ['Declined', declined],
          ].map(([label, value, format]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value === null ? '–' : <CountUp value={value} format={format} />}</dd>
            </div>
          ))}
        </dl>

        <section className="deposit">
          <Icon name="wallet" size={24} />
          <div>
            <h2>Cash to pay the admin</h2>
            <p>{plural(cash.orders, 'COD order')}, after your own trip pay</p>
          </div>
          <strong>{formatRupees(cash.amount)}</strong>
        </section>

        {(() => {
          const pending = remittanceData?.requests?.find((r) => r.status === 'pending')
          if (pending) {
            return (
              <p className="banner">
                Payment of {formatRupees(pending.amount)} reported (ref {pending.reference}) — waiting for the
                office to confirm it.
              </p>
            )
          }
          if (cash.amount > 0) {
            return (
              <div className="card earning">
                <h2>Pay the admin outside the app, then report it</h2>
                <p>Transfer {formatRupees(cash.amount)} by UPI or bank transfer, then enter the reference below.</p>
                <label className="field">
                  Payment reference
                  <input
                    type="text"
                    placeholder="UPI or bank transaction ID"
                    maxLength={60}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="button button--primary"
                  disabled={remitting || reference.trim().length < 3}
                  onClick={submitRemittance}
                >
                  Report payment of {formatRupees(cash.amount)}
                </button>
              </div>
            )
          }
          return null
        })()}

        {payouts.length > 0 && (
          <>
            <h2 className="section-title">Payments received</h2>
            <ul className="card history-list">
              {payouts.map((payout) => (
                <li key={payout.id}>
                  <span className="avatar">
                    <Icon name="wallet" size={19} />
                  </span>
                  <div>
                    <h3>{formatRupees(payout.amount)}</h3>
                    <p>
                      {shortDate(dayKey(payout.at))} · {plural(payout.jobs, 'trip')} · Ref{' '}
                      {payout.reference}
                    </p>
                  </div>
                  <span className="badge badge--green">Paid</span>
                </li>
              ))}
            </ul>
          </>
        )}

        {remittanceData?.requests?.some((r) => r.status !== 'pending') && (
          <>
            <h2 className="section-title">Payments reported</h2>
            <ul className="card history-list">
              {remittanceData.requests
                .filter((r) => r.status !== 'pending')
                .map((r) => (
                  <li key={r.id}>
                    <span className="avatar">
                      <Icon name="wallet" size={19} />
                    </span>
                    <div>
                      <h3>{formatRupees(r.amount)}</h3>
                      <p>
                        {shortDate(dayKey(r.requestedAt))} · {plural(r.jobs, 'order')} · Ref {r.reference}
                      </p>
                    </div>
                    <span className={r.status === 'confirmed' ? 'badge badge--green' : 'badge badge--red'}>
                      {r.status === 'confirmed' ? 'Confirmed' : 'Rejected'}
                    </span>
                  </li>
                ))}
            </ul>
          </>
        )}

        <h2 className="section-title">Completed jobs</h2>
        {jobs.length === 0 ? (
          <p className="empty">Your finished jobs will show here.</p>
        ) : (
          <ul className="card history-list">
            {jobs.map((job) => (
              <li key={job.id}>
                <Link to={`/jobs/${job.id}`} className="history-list__link">
                  <span className="avatar">
                    <Icon name={job.type === 'pickup' ? 'box' : 'truck'} size={19} />
                  </span>
                  <div>
                    <h3>
                      #{job.orderId} · {job.type === 'pickup' ? 'Pickup' : 'Delivery'}
                    </h3>
                    <p>{historyDetail(job, today)}</p>
                  </div>
                  <span className={job.status === 'done' ? 'badge badge--green' : 'badge badge--red'}>
                    {job.status === 'done' ? `+ ${formatRupees(job.pay.net)}` : 'Missed'}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  )
}
