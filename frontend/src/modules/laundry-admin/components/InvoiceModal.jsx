import { useResource } from '../hooks/hooks.js'
import { formatRupees, formatPhone, fullDay } from '../utils/utils.js'
import Bill from './Bill.jsx'
import Modal from './Modal.jsx'
import { LoadState } from './ui.jsx'

const dayOf = (date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(date))

export default function InvoiceModal({ code, onClose }) {
  const { data, error, reload } = useResource(`/orders/${code}/invoice`)

  return (
    <Modal title="Tax invoice" onClose={onClose} wide>
      {!data ? <LoadState error={error} onRetry={reload} /> : <Invoice invoice={data.invoice} />}
    </Modal>
  )
}

function Invoice({ invoice }) {
  const { seller, buyer, gst } = invoice

  return (
    <div className="invoice">
      <div className="invoice__parties">
        <div>
          <h3>{seller.legalName}</h3>
          <p>{seller.address}</p>
          <p>
            {seller.state} · GSTIN {seller.gstin}
          </p>
        </div>
        <div>
          <p>
            <strong>{invoice.number}</strong>
          </p>
          <p>{fullDay(dayOf(invoice.issuedAt))}</p>
          <p>Order #{invoice.orderCode}</p>
        </div>
      </div>

      <p>
        <strong>Bill to:</strong> {buyer.name}, {buyer.address}, {buyer.area} · {formatPhone(buyer.phone)}
      </p>

      <table>
        <thead>
          <tr>
            <th>Item (SAC {gst.sac})</th>
            <th>Qty</th>
            <th>Rate</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {invoice.items.map((item) => (
            <tr key={item.name}>
              <td>{item.name}</td>
              <td>{item.qty}</td>
              <td>{formatRupees(item.price)}</td>
              <td>{formatRupees(item.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <Bill bill={invoice} />
      <p className="hint">
        GST {gst.serviceRate}% on services and {gst.feeRate}% on fees, split equally into CGST and SGST.
      </p>
      <button type="button" className="button button--blue" onClick={() => window.print()}>
        Print
      </button>
    </div>
  )
}
