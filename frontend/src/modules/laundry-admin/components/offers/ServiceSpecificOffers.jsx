import { useState } from 'react'
import { useResource } from '../../hooks/hooks.js'
import { formatRupees } from '../../utils/utils.js'
import { Badge, Chips, LoadState, Stale } from '../ui.jsx'
import { STATUS_BADGES, formatDiscountSummary } from './offerConstants.js'

export default function ServiceSpecificOffers({ onCreateForScope, onEdit }) {
  const { data, error, reload } = useResource('/offers?limit=100')
  const [selectedCategory, setSelectedCategory] = useState('all')

  if (!data) return <LoadState error={error} onRetry={reload} />

  const { categories, services } = data.catalog
  const offers = data.offers.filter((o) => o.effectiveStatus !== 'archived')

  const catOptions = [['all', 'All categories'], ...Object.entries(categories)]
  const visibleServices =
    selectedCategory === 'all' ? services : services.filter((s) => s.category === selectedCategory)

  const matchingOffersFor = (service) =>
    offers.filter((offer) => {
      if (offer.applyToAllServices) return true
      if (offer.applicableCategories?.includes(service.category)) return true
      const ids = new Set([
        ...(offer.applicableServices ?? []),
        ...(offer.applicablePackages ?? []),
        ...(offer.eligibleGarments ?? []),
      ])
      return ids.has(service.id)
    })

  return (
    <>
      <Stale error={error} />
      <div className="card block" style={{ marginBottom: 20 }}>
        <div className="card__head">
          <div>
            <h2>Laundry Service-Specific Offers</h2>
            <p className="hint">
              Inspect which live catalogue services, garments, and packages have targeted discounts, and launch service-aware offers directly.
            </p>
          </div>
          <button
            type="button"
            className="button button--blue"
            onClick={() => onCreateForScope({ applyToAllServices: false, offerType: 'service_specific' })}
          >
            + New Service-Specific Offer
          </button>
        </div>
      </div>

      <Chips
        label="Filter by service category"
        options={catOptions}
        value={selectedCategory}
        onChange={setSelectedCategory}
      />

      <div className="offer-service-grid">
        {visibleServices.map((service) => {
          const matched = matchingOffersFor(service)
          const targeted = matched.filter((o) => !o.applyToAllServices)
          return (
            <section key={service.id} className="card block offer-service-card">
              <div className="card__head">
                <div>
                  <h3>{service.name}</h3>
                  <p className="hint">
                    {categories[service.category]} · {formatRupees(service.price)} / {service.pricingModel}
                  </p>
                </div>
                <Badge tone={targeted.length ? 'green' : 'grey'}>
                  {targeted.length} targeted
                </Badge>
              </div>

              <div className="offer-service-card__list">
                {matched.length === 0 ? (
                  <p className="hint">No active or scheduled offers cover this service yet.</p>
                ) : (
                  matched.map((offer) => {
                    const badge = STATUS_BADGES[offer.effectiveStatus] ?? { label: offer.effectiveStatus, tone: 'grey' }
                    return (
                      <div key={offer.id} className="offer-mini-row">
                        <div>
                          <span className="code">{offer.code || 'AUTO'}</span>{' '}
                          <span className="hint">· {formatDiscountSummary(offer)}</span>
                          <div className="hint">
                            {offer.applyToAllServices ? 'Global offer' : 'Targeted'}
                            {offer.serviceRules?.minWeightKg > 0 && ` · Min ${offer.serviceRules.minWeightKg} kg`}
                            {offer.serviceRules?.minGarmentQty > 0 && ` · Min ${offer.serviceRules.minGarmentQty} pcs`}
                            {offer.serviceRules?.minShoePairs > 0 && ` · Min ${offer.serviceRules.minShoePairs} pairs`}
                          </div>
                        </div>
                        <div className="row-actions" style={{ alignItems: 'center' }}>
                          <Badge tone={badge.tone}>{badge.label}</Badge>
                          <button
                            type="button"
                            className="link"
                            onClick={() => onEdit(offer)}
                          >
                            Edit
                          </button>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>

              <button
                type="button"
                className="button button--outline button--small button--block"
                onClick={() =>
                  onCreateForScope({
                    offerType: service.pricingModel === 'pack' ? 'package_discount' : 'service_specific',
                    applyToAllServices: false,
                    applicableServices: [service.id],
                    applicablePackages: service.pricingModel === 'pack' ? [service.id] : [],
                    eligibleGarments: service.pricingModel === 'piece' ? [service.id] : [],
                    name: `${service.name} Special`,
                  })
                }
              >
                + Offer for {service.name}
              </button>
            </section>
          )
        })}
      </div>
    </>
  )
}
