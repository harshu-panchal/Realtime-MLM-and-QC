import { useResource } from '../hooks/useResource.js'
import { dayOf, formatRupees } from '../utils/utils.js'
import Bill from '../components/Bill.jsx'
import FlowHeader from '../components/FlowHeader.jsx'
import LoadState from '../components/LoadState.jsx'

export default function Invoice({ orderId }) {
  const { data, error, reload } = useResource(`/orders/${orderId}/invoice`)

  return (
    <main className="screen">
      <FlowHeader title="Tax invoice" subtitle={`Order #${orderId}`} fallback={`/orders/${orderId}`} />
      {!data ? (
        <LoadState error={error} onRetry={reload} />
      ) : (
        <>
          <div className="screen__scroll">
            <Document invoice={data.invoice} />
          </div>
          <footer className="screen__footer">
            <button type="button" className="primary-button" onClick={() => window.print()}>
              Print or save as PDF
            </button>
          </footer>
        </>
      )}
    </main>
  )
}

function Document({ invoice }) {
  const { seller, buyer, gst, issuedAt } = invoice

  return (
    <article className="invoice">
      <header>
        <h2>{seller.legalName}</h2>
        <p>{seller.address}</p>
        <p>
          {seller.state} · GSTIN {seller.gstin}
        </p>
      </header>

      <dl className="invoice__facts">
        <div>
          <dt>Invoice no.</dt>
          <dd>{invoice.number}</dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>
            {dayOf(issuedAt)} {new Date(issuedAt).getFullYear()}
          </dd>
        </div>
        <div>
          <dt>Billed to</dt>
          <dd>
            {buyer.name}, {buyer.address}, {buyer.area}
          </dd>
        </div>
        <div>
          <dt>SAC code</dt>
          <dd>{gst.sac}</dd>
        </div>
      </dl>

      <table>
        <thead>
          <tr>
            <th>Item</th>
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
      <p className="muted invoice__note">
        GST {gst.serviceRate}% on services and {gst.feeRate}% on fees, split equally into CGST and
        SGST.
      </p>
    </article>
  )
}
