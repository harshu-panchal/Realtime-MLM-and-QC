import { useState } from 'react'
import { useResource } from '../hooks/useResource.js'
import { dayOf, formatRupees } from '../utils/utils.js'
import LoadState from '../components/LoadState.jsx'
import WithdrawSheet from '../components/WithdrawSheet.jsx'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'earning', label: 'Earnings' },
  { id: 'spent', label: 'Spent' },
]

export default function Wallet() {
  const { data, error, reload } = useResource('/wallet', { interval: 20_000 })
  const [filter, setFilter] = useState('all')
  const [withdrawing, setWithdrawing] = useState(false)
  const wallet = data?.wallet

  const notes = wallet
    ? [
        wallet.pendingCommission > 0 &&
          `${formatRupees(wallet.pendingCommission)} commission waiting for approval`,
        wallet.requested > 0 && `${formatRupees(wallet.requested)} withdrawal requested`,
      ].filter(Boolean)
    : []

  return (
    <main className="screen">
      <div className="screen__scroll">
        <h1 className="page-title">Wallet</h1>

        {!wallet ? (
          <LoadState error={error} onRetry={reload} />
        ) : (
          <>
            <section className="balance-card">
              <h2>Available balance</h2>
              <strong>{formatRupees(wallet.balance)}</strong>
              {notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
              <button type="button" onClick={() => setWithdrawing(true)}>
                Withdraw money
              </button>
            </section>

            <div className="chips chips--plain" role="group" aria-label="Filter transactions">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={filter === f.id}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <Transactions
              key={filter}
              rows={wallet.transactions.filter((t) => filter === 'all' || t.type === filter)}
            />
            <WithdrawSheet
              open={withdrawing}
              wallet={wallet}
              onDone={reload}
              onClose={() => setWithdrawing(false)}
            />
          </>
        )}
      </div>
    </main>
  )
}

function Transactions({ rows }) {
  return (
    <ul className="card rows transactions">
      {rows.map((t) => (
        <li key={t.id}>
          <div>
            <h3>{t.title}</h3>
            <p>{[t.detail, dayOf(t.at)].filter(Boolean).join(' · ')}</p>
          </div>
          <strong className={t.amount > 0 ? 'is-credit' : undefined}>
            {t.amount > 0 ? '+' : '−'} {formatRupees(t.amount)}
          </strong>
        </li>
      ))}
      {rows.length === 0 && <li>No transactions yet.</li>}
    </ul>
  )
}
