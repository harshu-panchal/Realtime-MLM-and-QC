import { useState } from 'react'
import { useStore } from '../context/store.jsx'
import { formatRupees } from '../utils/utils.js'
import Sheet from './Sheet.jsx'
import { useToast } from './Toast.jsx'

export default function WithdrawSheet({ open, wallet, onDone, onClose }) {
  return (
    <Sheet open={open} title="Withdraw money" onClose={onClose}>
      <WithdrawForm wallet={wallet} onDone={onDone} onClose={onClose} />
    </Sheet>
  )
}

function WithdrawForm({ wallet, onDone, onClose }) {
  const { request } = useStore()
  const showToast = useToast()
  const [amount, setAmount] = useState('')
  const [upi, setUpi] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (event) => {
    event.preventDefault()
    const value = Number(amount)
    if (!Number.isInteger(value) || value < wallet.minWithdrawal) {
      return setError(`Enter at least ${formatRupees(wallet.minWithdrawal)}`)
    }
    if (value > wallet.withdrawable) return setError('Amount is more than you can withdraw')

    setBusy(true)
    try {
      await request('/wallet/withdrawals', { method: 'POST', body: { amount: value, upi: upi.trim() } })
      showToast(`Withdrawal of ${formatRupees(value)} requested`)
      onDone()
      onClose()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
    return undefined
  }

  return (
    <form className="form" onSubmit={handleSubmit} noValidate>
      <p className="form__hint">
        You can withdraw up to {formatRupees(wallet.withdrawable)}. Requests are paid after approval.
      </p>
      <label>
        Amount (₹)
        <input
          inputMode="numeric"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value.replace(/\D/g, ''))
            setError('')
          }}
        />
      </label>
      <label>
        UPI ID
        <input
          autoCapitalize="none"
          spellCheck="false"
          placeholder="name@bank"
          value={upi}
          onChange={(e) => {
            setUpi(e.target.value)
            setError('')
          }}
        />
      </label>
      {error && (
        <p className="form__error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="primary-button" disabled={busy}>
        Request withdrawal
      </button>
    </form>
  )
}
