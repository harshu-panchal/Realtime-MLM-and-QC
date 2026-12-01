import { mediaUrl } from '../api/client.js'
import { copyText, formatRupees, shortDate } from '../utils/utils.js'
import { useToast } from './Toast.jsx'

function headline(offer) {
  if (offer.discountType === 'buy_x_get_y' || offer.offerType === 'buy_x_get_y') {
    const b = offer.buyXGetY ?? { buyQty: 2, getQty: 1, getDiscountPercent: 100 }
    return `Buy ${b.buyQty} Get ${b.getQty} ${b.getDiscountPercent === 100 ? 'Free' : `${b.getDiscountPercent}% Off`}`
  }
  const base = offer.discountType === 'flat' ? `${formatRupees(offer.value)} OFF` : `${offer.value}% OFF`
  return offer.maxDiscount ? `${base} · Up to ${formatRupees(offer.maxDiscount)}` : base
}

function minRequirements(offer) {
  const parts = []
  if (offer.minBookingAmount > 0) parts.push(`Min order ${formatRupees(offer.minBookingAmount)}`)
  if (offer.minEligibleAmount > 0) parts.push(`Min eligible ${formatRupees(offer.minEligibleAmount)}`)
  if (offer.serviceRules?.minWeightKg > 0) parts.push(`Min ${offer.serviceRules.minWeightKg} kg`)
  if (offer.serviceRules?.minGarmentQty > 0) parts.push(`Min ${offer.serviceRules.minGarmentQty} garments`)
  if (offer.serviceRules?.minShoePairs > 0) parts.push(`Min ${offer.serviceRules.minShoePairs} pairs`)
  if (offer.firstOrderOnly) parts.push('First booking only')
  return parts
}

export default function OfferCard({
  offer,
  hasCart = false,
  isApplied = false,
  onApply,
  onRemove,
  onUseAndBook,
  busy = false,
}) {
  const showToast = useToast()
  const mins = minRequirements(offer)
  const expiry = offer.validity?.endDate ? `Valid till ${shortDate(offer.validity.endDate.slice(0, 10))}` : ''
  const dim = hasCart && !offer.applicable

  const copyCode = async () => {
    if (!offer.code) return
    const ok = await copyText(offer.code)
    showToast(ok ? `Copied ${offer.code}` : 'Could not copy code')
  }

  return (
    <article className={`card offer-card${dim ? ' is-ineligible' : ''}${isApplied ? ' is-applied' : ''}`}>
      <div className={`offer-card__banner offer-card__banner--${offer.bannerTheme || 'blue'}`}>
        {offer.bannerUrl && <img src={mediaUrl(offer.bannerUrl)} alt="" />}
        <div className="offer-card__banner-body">
          <span className="offer-card__type">{offer.autoApply ? 'Automatic Offer' : offer.offerTypeLabel}</span>
          <strong>{headline(offer)}</strong>
          <h3>{offer.name}</h3>
        </div>
      </div>

      <div className="offer-card__content">
        {offer.description && <p className="offer-card__desc">{offer.description}</p>}

        <div className="offer-card__tags">
          {(offer.scopeLabels ?? []).map((lbl) => (
            <span key={lbl} className="offer-chip">
              {lbl}
            </span>
          ))}
        </div>

        {(mins.length > 0 || expiry) && (
          <p className="offer-card__meta">
            {[...mins, expiry].filter(Boolean).join(' · ')}
          </p>
        )}

        <div className="offer-card__footer">
          {offer.code ? (
            <button type="button" className="offer-code-pill" onClick={copyCode} title="Copy coupon code">
              <strong>{offer.code}</strong>
              <span>Copy</span>
            </button>
          ) : (
            <span className="offer-code-pill offer-code-pill--auto">Auto-applied</span>
          )}

          {hasCart ? (
            isApplied ? (
              <div className="offer-card__actions">
                <span className="badge badge--green">
                  Applied · Save {formatRupees(offer.estimatedDiscount || 0)}
                </span>
                {onRemove && (
                  <button type="button" className="text-button" onClick={onRemove} disabled={busy}>
                    Remove
                  </button>
                )}
              </div>
            ) : offer.applicable ? (
              <button
                type="button"
                className="soft-button offer-card__apply"
                disabled={busy}
                onClick={() => onApply?.(offer)}
              >
                {offer.estimatedDiscount > 0 ? `Apply · Save ${formatRupees(offer.estimatedDiscount)}` : 'Apply'}
              </button>
            ) : (
              <span className="badge badge--amber">{offer.reason || 'Not applicable'}</span>
            )
          ) : offer.applicable ? (
            <button
              type="button"
              className="soft-button offer-card__apply"
              onClick={() => onUseAndBook?.(offer)}
            >
              Book with offer ›
            </button>
          ) : (
            <span className="badge badge--amber">{offer.reason || 'Not eligible'}</span>
          )}
        </div>

        {hasCart && !offer.applicable && offer.reason && (
          <p className="offer-card__reason" role="status">
            {offer.reason}
          </p>
        )}
      </div>
    </article>
  )
}
