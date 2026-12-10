import { useState } from 'react'
import { useAction, useResource } from '../hooks/hooks.js'
import { dateTime, formatRupees } from '../utils/utils.js'
import { FormModal } from './Modal.jsx'
import { LoadState, Stale, Table } from './ui.jsx'

/** What drivers are owed, and the record of what they have been paid. */
export default function DriverEarnings() {
  const { data, error, reload } = useResource('/finance/driver-earnings', { interval: 15_000 })
  const { data: requests, reload: reloadRequests } = useResource('/finance/driver-payout-requests', {
    interval: 15_000,
  })
  const [run, busy] = useAction()
  const [requestBusy, setRequestBusy] = useState(null)
  const [paying, setPaying] = useState(null)

  if (!data) return <LoadState error={error} onRetry={reload} />

  const pay = async ({ reference }) => {
    const result = await run(`/finance/drivers/${paying.id}/payout`, {
      body: { reference, expected: paying.amount },
      message: 'Payout recorded',
    })
    if (result) setPaying(null)
    reload()
    reloadRequests()
  }

  const decide = async (request, decision) => {
    setRequestBusy(request.id)
    await run(`/finance/driver-payout-requests/${request.id}/${decision}`, {
      body: decision === 'approve' ? { expected: request.amount } : undefined,
      message:
        decision === 'approve'
          ? (res) => (res?.payout ? `Approved and paid ${formatRupees(res.payout.amount)}` : 'Payout request approved and paid')
          : 'Payout request rejected',
    })
    setRequestBusy(null)
    reload()
    reloadRequests()
  }

  return (
    <>
      <Stale error={error} />
      <h2 className="section-title">Payout requests</h2>
      <Table columns={['Requested', 'Driver', 'Trips', 'Amount', '']} empty="No driver has requested a payout.">
        {(requests ?? []).map((row) => (
          <tr key={row.id}>
            <td>{dateTime(row.requestedAt)}</td>
            <td className="strong">{row.driverName}</td>
            <td>
              {row.jobs}
              {row.requestedJobs != null && row.requestedJobs !== row.jobs && (
                <div className="hint">requested {row.requestedJobs}</div>
              )}
            </td>
            <td className="strong">
              {formatRupees(row.amount)}
              {row.requestedAmount != null && row.requestedAmount !== row.amount && (
                <div className="hint">requested {formatRupees(row.requestedAmount)}</div>
              )}
            </td>
            <td>
              <button
                type="button"
                className="button button--green button--small"
                disabled={requestBusy === row.id || row.amount <= 0}
                title={row.amount <= 0 ? 'Nothing is owed right now — reject to clear this request' : undefined}
                onClick={() => decide(row, 'approve')}
              >
                Approve &amp; pay
              </button>{' '}
              <button
                type="button"
                className="button button--small"
                disabled={requestBusy === row.id}
                onClick={() => decide(row, 'reject')}
              >
                Reject
              </button>
            </td>
          </tr>
        ))}
      </Table>

      <h2 className="section-title">To be paid</h2>
      <Table
        columns={['Driver', 'Trips', 'Trip fees', 'Commission', 'GST', 'Incentives', 'To pay', 'Cash held', '']}
        empty="No driver is owed anything."
      >
        {data.owed.map((row) => (
          <tr key={row.id}>
            <td className="strong">{row.name}</td>
            <td>{row.jobs}</td>
            <td>{formatRupees(row.gross)}</td>
            <td>− {formatRupees(row.commission)}</td>
            <td>− {formatRupees(row.commissionGst)}</td>
            <td>{formatRupees(row.incentives)}</td>
            <td className="strong">{formatRupees(row.amount)}</td>
            <td>{formatRupees(row.cashHeld)}</td>
            <td>
              <button
                type="button"
                className="button button--green button--small"
                disabled={busy || row.amount <= 0}
                // The amount is fixed when the dialog opens.
                onClick={() => setPaying(row)}
              >
                Record payout
              </button>
            </td>
          </tr>
        ))}
      </Table>

      <h2 className="section-title">Payout history</h2>
      <Table
        columns={['Date', 'Driver', 'Trips', 'Commission + GST', 'Paid', 'Reference', 'Recorded by']}
        empty="No driver payouts have been recorded."
      >
        {data.payouts.map((row) => (
          <tr key={row.id}>
            <td>{dateTime(row.at)}</td>
            <td className="strong">{row.driverName}</td>
            <td>{row.jobs}</td>
            <td>{formatRupees(Math.round((row.commission + row.commissionGst) * 100) / 100)}</td>
            <td className="strong">{formatRupees(row.amount)}</td>
            <td>{row.reference}</td>
            <td>{row.paidBy}</td>
          </tr>
        ))}
      </Table>

      {paying && (
        <FormModal
          title={`Pay ${formatRupees(paying.amount)} to ${paying.name}`}
          submitLabel="Mark as paid"
          busy={busy}
          fields={[
            {
              name: 'reference',
              label:
                paying.cashHeld > 0
                  ? `Payment reference (they still hold ${formatRupees(paying.cashHeld)} cash)`
                  : 'Payment reference (UPI or bank transaction ID)',
              maxLength: 60,
            },
          ]}
          onSubmit={pay}
          onClose={() => setPaying(null)}
        />
      )}
    </>
  )
}
