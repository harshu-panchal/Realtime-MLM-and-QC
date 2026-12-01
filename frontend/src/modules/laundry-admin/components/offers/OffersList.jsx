import { mediaUrl } from '../../api/api.js'
import { useState } from 'react'
import { useAction, useDebounced, useResource } from '../../hooks/hooks.js'
import { formatNumber, formatRupees, shortDate } from '../../utils/utils.js'
import { ConfirmModal } from '../Modal.jsx'
import { Badge, LoadState, Stale, Table, Toggle } from '../ui.jsx'
import { OFFER_TYPES, OFFER_TYPE_LABELS, STATUS_BADGES, formatDiscountSummary } from './offerConstants.js'


export default function OffersList({ onCreate, onEdit }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [offerType, setOfferType] = useState('')
  const [scope, setScope] = useState('all')
  const [page, setPage] = useState(1)
  const [confirmDelete, setConfirmDelete] = useState(null)

  const q = useDebounced(search.trim())
  const params = new URLSearchParams({
    page: String(page),
    limit: '15',
    ...(q ? { q } : {}),
    ...(status !== 'all' ? { status } : {}),
    ...(offerType ? { offerType } : {}),
    ...(scope !== 'all' ? { scope } : {}),
  })

  const { data, error, reload } = useResource(`/offers?${params}`)
  const [run, busy] = useAction()

  if (!data) return <LoadState error={error} onRetry={reload} />

  const toggleStatus = async (offer) => {
    const next = offer.effectiveStatus === 'active' || offer.effectiveStatus === 'scheduled' ? 'inactive' : 'active'
    const res = await run(`/offers/${offer.id}/status`, {
      method: 'PATCH',
      body: { status: next },
      message: `${offer.code || offer.name} is now ${next === 'active' ? 'active' : 'paused'}`,
    })
    if (res) reload()
  }

  const removeOffer = async () => {
    const res = await run(`/offers/${confirmDelete.id}`, {
      method: 'DELETE',
      message: (r) => (r.archived ? 'Offer archived (redemption history preserved)' : 'Offer deleted'),
    })
    setConfirmDelete(null)
    if (res) reload()
  }

  return (
    <>
      <Stale error={error} />

      <div className="card block offer-filters">
        <div className="offer-filters__row">
          <input
            type="search"
            className="search"
            placeholder="Search offer name or coupon code"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value)
              setPage(1)
            }}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="scheduled">Scheduled</option>
            <option value="inactive">Paused</option>
            <option value="expired">Expired</option>
            <option value="archived">Archived</option>
          </select>
          <select
            aria-label="Filter by offer type"
            value={offerType}
            onChange={(e) => {
              setOfferType(e.target.value)
              setPage(1)
            }}
          >
            <option value="">All offer types</option>
            {OFFER_TYPES.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by service scope"
            value={scope}
            onChange={(e) => {
              setScope(e.target.value)
              setPage(1)
            }}
          >
            <option value="all">All scopes</option>
            <option value="all_services">All services</option>
            <option value="service_specific">Service-specific only</option>
          </select>
          <button type="button" className="button button--blue" onClick={() => onCreate()}>
            + Create New Offer
          </button>
        </div>
      </div>

      <Table
        columns={['Offer', 'Code & Type', 'Discount', 'Applicable services', 'Validity', 'Usage', 'Status', 'Actions']}
        empty="No offers match your filters."
      >
        {data.offers.map((offer) => {
          const badge = STATUS_BADGES[offer.effectiveStatus] ?? { label: offer.effectiveStatus, tone: 'grey' }
          const used = offer.usageStats?.redeemedCount ?? 0
          const reserved = offer.usageStats?.reservedCount ?? 0
          const limit = offer.usageLimits?.totalLimit
          return (
            <tr key={offer.id}>
              <td>
                <div className="offer-cell">
                  {offer.bannerUrl ? (
                    <img className="offer-thumb" src={mediaUrl(offer.bannerUrl)} alt="" />
                  ) : (
                    <span className={`offer-thumb offer-thumb--${offer.bannerTheme || 'blue'}`}>%</span>
                  )}
                  <div>
                    <div className="strong">{offer.name || offer.code}</div>
                    {offer.description && <div className="hint offer-cell__desc">{offer.description}</div>}
                  </div>
                </div>
              </td>
              <td>
                <div className="code">{offer.code || 'AUTO'}</div>
                <div className="hint">
                  {OFFER_TYPE_LABELS[offer.offerType] || offer.offerType}
                  {offer.autoApply && ' · Auto-apply'}
                </div>
              </td>
              <td>
                <div className="strong">{formatDiscountSummary(offer)}</div>
                <div className="hint">
                  {offer.minBookingAmount > 0 && `Min order ${formatRupees(offer.minBookingAmount)}`}
                  {offer.minEligibleAmount > 0 && ` · Min eligible ${formatRupees(offer.minEligibleAmount)}`}
                </div>
              </td>
              <td>
                <div className="offer-scope-tags">
                  {(offer.scopeLabels ?? []).slice(0, 3).map((lbl) => (
                    <Badge key={lbl} tone={offer.applyToAllServices ? 'grey' : 'blue'}>
                      {lbl}
                    </Badge>
                  ))}
                  {(offer.scopeLabels?.length ?? 0) > 3 && (
                    <span className="hint">+{offer.scopeLabels.length - 3} more</span>
                  )}
                </div>
              </td>
              <td>
                {offer.validity?.startDate || offer.validity?.endDate ? (
                  <div className="hint">
                    {offer.validity.startDate ? shortDate(offer.validity.startDate) : 'Now'} –{' '}
                    {offer.validity.endDate ? shortDate(offer.validity.endDate) : 'No expiry'}
                  </div>
                ) : (
                  <span className="hint">Always valid</span>
                )}
              </td>
              <td>
                <div className="strong">
                  {formatNumber(used)}
                  {limit ? ` / ${formatNumber(limit)}` : ''}
                </div>
                {reserved > 0 && <div className="hint">{reserved} reserved</div>}
              </td>
              <td>
                <div className="row-actions" style={{ alignItems: 'center' }}>
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                  {offer.effectiveStatus !== 'archived' && offer.effectiveStatus !== 'expired' && (
                    <Toggle
                      on={offer.effectiveStatus === 'active' || offer.effectiveStatus === 'scheduled'}
                      label={`Toggle ${offer.name || offer.code}`}
                      disabled={busy}
                      onClick={() => toggleStatus(offer)}
                    />
                  )}
                </div>
              </td>
              <td>
                <div className="row-actions">
                  <button
                    type="button"
                    className="button button--soft button--small"
                    onClick={() => onEdit(offer)}
                  >
                    Edit
                  </button>
                  {offer.effectiveStatus !== 'archived' && (
                    <button
                      type="button"
                      className="button button--danger-outline button--small"
                      disabled={busy}
                      onClick={() => setConfirmDelete(offer)}
                    >
                      {used > 0 ? 'Archive' : 'Delete'}
                    </button>
                  )}
                </div>
              </td>
            </tr>
          )
        })}
      </Table>

      {data.total > 0 && (
        <div className="more">
          <span>
            Showing {data.offers.length} of {formatNumber(data.total)} offers (Page {data.page} of {data.pages})
          </span>
          <div className="row-actions">
            <button
              type="button"
              className="button button--outline button--small"
              disabled={data.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              type="button"
              className="button button--outline button--small"
              disabled={data.page >= data.pages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {confirmDelete && (
        <ConfirmModal
          title={`${confirmDelete.usageStats?.redeemedCount > 0 ? 'Archive' : 'Delete'} ${confirmDelete.name || confirmDelete.code}?`}
          message={
            confirmDelete.usageStats?.redeemedCount > 0
              ? 'This offer has redemption history, so it will be archived and deactivated to protect financial audit records.'
              : 'This offer has never been redeemed and will be permanently deleted.'
          }
          confirmLabel={confirmDelete.usageStats?.redeemedCount > 0 ? 'Archive offer' : 'Delete offer'}
          danger
          busy={busy}
          onConfirm={removeOffer}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </>
  )
}
