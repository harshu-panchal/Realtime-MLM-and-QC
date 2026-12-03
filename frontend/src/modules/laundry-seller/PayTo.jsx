import { useState } from 'react'

/** Where the admin sends this shop's money. */
export default function PayTo({ shop, act }) {
  const [payTo, setPayTo] = useState(shop.payTo ?? { method: 'upi', account: '' })
  const [saved, setSaved] = useState(false)

  const change = (patch) => {
    setPayTo((p) => ({ ...p, ...patch }))
    setSaved(false)
  }

  const save = async (event) => {
    event.preventDefault()
    setSaved(await act('/me/payto', { method: 'PUT', body: payTo }))
  }

  return (
    <form className="ls-card ls-form" onSubmit={save}>
      <h2>Where to pay you</h2>
      <label>
        Method
        <select value={payTo.method} onChange={(e) => change({ method: e.target.value })}>
          <option value="upi">UPI</option>
          <option value="bank">Bank account</option>
        </select>
      </label>
      <label>
        {payTo.method === 'upi' ? 'UPI ID' : 'Account number and IFSC'}
        <input
          required
          minLength={5}
          maxLength={100}
          value={payTo.account}
          onChange={(e) => change({ account: e.target.value })}
        />
      </label>
      <button type="submit" className="ls-primary">
        {saved ? 'Saved' : 'Save'}
      </button>
    </form>
  )
}
