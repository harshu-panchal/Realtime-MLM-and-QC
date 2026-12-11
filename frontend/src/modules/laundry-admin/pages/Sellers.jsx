import { useState } from 'react'
import { useAction, useResource } from '../hooks/hooks.js'
import { useRouter } from '../routes/router.jsx'
import Modal, { FormModal } from '../components/Modal.jsx'
import FileViewer from '../components/FileViewer.jsx'
import { dateTime, formatRupees, shortDate } from '../utils/utils.js'
import { Badge, Chips, LoadState, PageHeader, Stale, Table } from '../components/ui.jsx'

const STATUSES = {
  pending: ['Waiting', 'amber'],
  approved: ['Approved', 'green'],
  rejected: ['Rejected', 'red'],
  blocked: ['Blocked', 'grey'],
}

// The pages of the sellers section, with the shops each one lists.
const VIEWS = {
  '/sellers/applications': {
    title: 'Seller applications',
    subtitle: 'Shops waiting for your approval, and those you turned down.',
    statuses: ['pending', 'rejected'],
    columns: ['Shop', 'Owner', 'Zone', 'Status', ''],
    empty: 'No applications. Shops register at /laundaryseller.',
  },
  '/sellers/all': {
    title: 'All sellers',
    subtitle: 'Approved shops are shown to customers in their zone.',
    statuses: ['approved', 'blocked'],
    columns: ['Shop', 'Owner', 'Zone', 'Status', ''],
    empty: 'No sellers yet.',
  },
  '/sellers/payouts': {
    title: 'Commission & payouts',
    subtitle: 'Your share from each shop, and what you owe them.',
    statuses: ['approved', 'blocked', 'pending', 'rejected'],
    columns: ['Shop', 'Commission', 'Owed', 'Pay to'],
    empty: 'No sellers yet.',
  },
}

export default function Sellers() {
  const { pathname } = useRouter()
  const view = VIEWS[pathname]
  const isPayouts = pathname === '/sellers/payouts'
  const { data, error, reload, replace } = useResource('/shops', { interval: 15_000 })
  const { data: payoutRequests, reload: reloadPayoutRequests } = useResource('/shops/payout-requests', {
    interval: 15_000,
  })
  const [run, busy] = useAction()
  const [filter, setFilter] = useState('all')
  const [viewing, setViewing] = useState(null)
  // The shop being rejected or blocked, while the reason is typed.
  const [refusing, setRefusing] = useState(null)
  // { type: 'rate' | 'ownRate' | 'pay', shop }
  const [money, setMoney] = useState(null)
  const [file, setFile] = useState(null)
  const [requestBusy, setRequestBusy] = useState(null)

  if (!data) return <LoadState error={error} onRetry={reload} />
  // A laundry service still running older code answers without these.
  if (!data.payouts) {
    return <LoadState error={{ message: 'Restart the laundry service, then try again.' }} onRetry={reload} />
  }

  const listed = data.shops.filter(
    // On the payouts page, a shop being re-checked still shows while money is owed.
    (shop) =>
      view.statuses.includes(shop.status) &&
      (!isPayouts || ['approved', 'blocked'].includes(shop.status) || shop.owed.amount > 0),
  )
  const shops = listed.filter((shop) => filter === 'all' || shop.status === filter)
  const filters = [['all', 'All'], ...view.statuses.map((id) => [id, STATUSES[id][0]])]
  const viewed = data.shops.find((shop) => shop.id === viewing)

  const decide = async (shop, decision, reason) => {
    const result = await run(`/shops/${shop.id}/${decision}`, {
      body: { reason },
      message: `${shop.name}: ${decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'blocked'}`,
    })
    if (result) {
      replace(result)
      setRefusing(null)
    }
  }

  const saveMoney = async (values) => {
    const { type, shop } = money
    const result =
      type === 'pay'
        ? await run(`/shops/${shop.id}/payout`, {
            body: { reference: values.reference, expected: shop.owed.amount },
            message: 'Payment recorded',
          })
        : await run(type === 'rate' ? '/shops/commission' : `/shops/${shop.id}/commission`, {
            method: 'PUT',
            body: { rate: values.rate },
            message: 'Commission saved',
          })
    if (result) {
      replace(result)
      setMoney(null)
    }
  }

  const rateField = (value, label) => ({ name: 'rate', label, type: 'number', min: 0, max: 100, step: '0.01', value })

  const decidePayoutRequest = async (req, decision) => {
    setRequestBusy(req.id)
    await run(`/shops/payout-requests/${req.id}/${decision}`, {
      body: decision === 'approve' ? { expected: req.amount } : undefined,
      message:
        decision === 'approve'
          ? (res) => (res?.payout ? `Approved and paid ${formatRupees(res.payout.amount)}` : 'Payout request approved and paid')
          : 'Payout request rejected',
    })
    setRequestBusy(null)
    reload()
    reloadPayoutRequests()
  }

  return (
    <>
      <PageHeader title={view.title} subtitle={view.subtitle}>
        {isPayouts && (
          <button type="button" className="button button--outline" onClick={() => setMoney({ type: 'rate' })}>
            General commission: {data.commissionRate}%
          </button>
        )}
      </PageHeader>
      <Stale error={error} />
      {isPayouts && (
        <>
          <h2>Payout requests</h2>
          <Table columns={['Requested', 'Shop', 'Orders', 'Amount', '']} empty="No shop has requested a payout.">
            {(payoutRequests ?? []).map((row) => (
              <tr key={row.id}>
                <td>{dateTime(row.requestedAt)}</td>
                <td className="strong">{row.shopName}</td>
                <td>
                  {row.orders}
                  {row.requestedOrders != null && row.requestedOrders !== row.orders && (
                    <div className="hint">requested {row.requestedOrders}</div>
                  )}
                </td>
                <td className="strong">
                  {row.amount < 0 ? `Shop owes ${formatRupees(Math.abs(row.amount))}` : formatRupees(row.amount)}
                  {row.requestedAmount != null && row.requestedAmount !== row.amount && (
                    <div className="hint">requested {formatRupees(row.requestedAmount)}</div>
                  )}
                </td>
                <td>
                  <button
                    type="button"
                    className="button button--blue"
                    disabled={requestBusy === row.id || row.amount <= 0}
                    title={row.amount <= 0 ? 'Nothing is owed to this shop — reject to clear this request' : undefined}
                    onClick={() => decidePayoutRequest(row, 'approve')}
                  >
                    Approve &amp; pay
                  </button>{' '}
                  <button
                    type="button"
                    className="button button--soft"
                    disabled={requestBusy === row.id}
                    onClick={() => decidePayoutRequest(row, 'reject')}
                  >
                    Reject
                  </button>
                </td>
              </tr>
            ))}
          </Table>
        </>
      )}
      {!isPayouts && <Chips label="Shop status" options={filters} value={filter} onChange={setFilter} />}
      <Table columns={view.columns} empty={view.empty}>
        {shops.map((shop) => (
          <tr key={shop.id}>
            <td>
              <strong>{shop.name}</strong>
              {shop.commissionHold && (
                <span title={`Owes ${formatRupees(shop.outstandingCommission)}; new bookings blocked`}>
                  {' '}
                  <Badge tone="red">Payment due</Badge>
                </span>
              )}
              <br />
              {shop.address}
            </td>
            {!isPayouts && (
              <>
                <td>
                  {shop.ownerName}
                  <br />
                  {shop.phone}
                </td>
                <td>{shop.zone ?? 'Outside zones'}</td>
                <td title={shop.note}>
                  <Badge tone={STATUSES[shop.status][1]}>{STATUSES[shop.status][0]}</Badge>
                </td>
              </>
            )}
            {isPayouts && (
              <>
                <td>
                  <button type="button" className="text-button" onClick={() => setMoney({ type: 'ownRate', shop })}>
                    {shop.commissionRate ?? data.commissionRate}%{shop.commissionRate === null && ' (general)'}
                  </button>
                </td>
                <td>
                  {formatRupees(Math.abs(shop.owed.amount))}
                  {shop.owed.amount < 0 && ' (shop owes you)'}
                  {shop.owed.amount !== 0 && (
                    <>
                      <br />
                      <button type="button" className="text-button" onClick={() => setMoney({ type: 'pay', shop })}>
                        {shop.owed.amount > 0 ? 'Record payment' : 'Record receipt'}
                      </button>
                    </>
                  )}
                </td>
                <td>{shop.payTo ? `${shop.payTo.method.toUpperCase()}: ${shop.payTo.account}` : 'Not added'}</td>
              </>
            )}
            {!isPayouts && (
              <td>
                <button type="button" className="text-button" onClick={() => setViewing(shop.id)}>
                  View
                </button>{' '}
                {shop.status !== 'approved' && (
                  <button type="button" className="button button--blue" disabled={busy} onClick={() => decide(shop, 'approve')}>
                    Approve
                  </button>
                )}{' '}
                {shop.status === 'pending' && (
                  <button type="button" className="button button--soft" onClick={() => setRefusing({ shop, decision: 'reject' })}>
                    Reject
                  </button>
                )}
                {shop.status === 'approved' && (
                  <button type="button" className="button button--danger" onClick={() => setRefusing({ shop, decision: 'block' })}>
                    Block
                  </button>
                )}
              </td>
            )}
          </tr>
        ))}
      </Table>

      {isPayouts && data.payouts.length > 0 && (
        <>
          <h2>Payments to shops</h2>
          <Table columns={['Date', 'Shop', 'Orders', 'Amount', 'Reference']} empty="">
            {data.payouts.map((p) => (
              <tr key={p.id}>
                <td>{shortDate(p.at)}</td>
                <td>{p.shopName}</td>
                <td>{p.orders}</td>
                <td>
                  {formatRupees(Math.abs(p.amount))}
                  {p.amount < 0 && ' received'}
                </td>
                <td>{p.reference}</td>
              </tr>
            ))}
          </Table>
        </>
      )}

      {money?.type === 'pay' && (
        <FormModal
          title={`${money.shop.owed.amount > 0 ? 'Pay' : 'Receive from'} ${money.shop.name} ${formatRupees(Math.abs(money.shop.owed.amount))}`}
          fields={[
            {
              name: 'reference',
              label: money.shop.owed.amount < 0
                ? 'The shop kept cash from customers. Enter the reference of the money it sent you'
                : money.shop.payTo
                ? `Send it by ${money.shop.payTo.method.toUpperCase()} to ${money.shop.payTo.account}, then enter the reference`
                : 'The shop has not added payment details. Enter the payment reference',
              minLength: 3,
              maxLength: 60,
            },
          ]}
          submitLabel="Record"
          busy={busy}
          onSubmit={saveMoney}
          onClose={() => setMoney(null)}
        />
      )}
      {money?.type === 'rate' && (
        <FormModal
          title="Commission for all shops"
          fields={[rateField(data.commissionRate, 'Percent of item total, for new orders')]}
          submitLabel="Save"
          busy={busy}
          onSubmit={saveMoney}
          onClose={() => setMoney(null)}
        />
      )}
      {money?.type === 'ownRate' && (
        <FormModal
          title={`Commission for ${money.shop.name}`}
          fields={[
            {
              ...rateField(money.shop.commissionRate ?? '', 'Percent (leave empty for the general rate)'),
              required: false,
            },
          ]}
          submitLabel="Save"
          busy={busy}
          onSubmit={saveMoney}
          onClose={() => setMoney(null)}
        />
      )}
      {file && <FileViewer title={file.title} path={file.path} onClose={() => setFile(null)} />}

      {viewed && !file && (
        <Modal title={viewed.name} onClose={() => setViewing(null)}>
          <p>
            {viewed.address}
            {viewed.gstin && ` · GSTIN ${viewed.gstin}`}
          </p>
          {viewed.location && (
            <p>
              <a
                className="link"
                href={`https://www.google.com/maps/search/?api=1&query=${viewed.location.lat},${viewed.location.lng}`}
                target="_blank"
                rel="noreferrer"
              >
                Open location on the map
              </a>
            </p>
          )}
          <h3>Documents</h3>
          {viewed.documents.length === 0 && <p>None uploaded.</p>}
          {viewed.documents.map((type) => (
            <p key={type}>
              <button
                type="button"
                className="link"
                onClick={() => setFile({ title: data.documentTypes[type], path: `/shops/${viewed.id}/documents/${type}` })}
              >
                {data.documentTypes[type]}
              </button>
            </p>
          ))}
          <h3>Services</h3>
          {!(viewed.services?.length || viewed.categories.length) && <p>No services added yet.</p>}
          {viewed.services?.length > 0 && (
            <ul className="list">
              {viewed.services.map((svc) => (
                <li key={svc.id}>
                  <div>
                    <strong>{svc.name}</strong>
                    <p>
                      {svc.categoryName} → {svc.subcategoryName} · ₹{svc.price}
                      {svc.status !== 'active' ? ' (Inactive)' : ''}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {viewed.categories.map((category) => (
            <div key={category.id}>
              <h3>{category.name} (Legacy)</h3>
              <p>{category.items.map((i) => `${i.name} ₹${i.price}`).join(', ') || 'No items'}</p>
            </div>
          ))}
        </Modal>
      )}

      {refusing && (
        <FormModal
          title={`${refusing.decision === 'reject' ? 'Reject' : 'Block'} ${refusing.shop.name}`}
          fields={[{ name: 'reason', label: 'Reason (the shop sees this)', minLength: 3, maxLength: 200 }]}
          submitLabel={refusing.decision === 'reject' ? 'Reject' : 'Block'}
          busy={busy}
          onSubmit={({ reason }) => decide(refusing.shop, refusing.decision, reason)}
          onClose={() => setRefusing(null)}
        />
      )}
    </>
  )
}
