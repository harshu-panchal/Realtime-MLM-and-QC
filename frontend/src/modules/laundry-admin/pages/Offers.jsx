import { useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { Chips, PageHeader } from '../components/ui.jsx'
import OffersDashboard from '../components/offers/OffersDashboard.jsx'
import OffersList from '../components/offers/OffersList.jsx'
import OfferForm from '../components/offers/OfferForm.jsx'
import ServiceSpecificOffers from '../components/offers/ServiceSpecificOffers.jsx'
import RedemptionHistory from '../components/offers/RedemptionHistory.jsx'
import OfferAnalytics from '../components/offers/OfferAnalytics.jsx'
import OfferSettings from '../components/offers/OfferSettings.jsx'

const TABS = [
  ['dashboard', 'Overview Dashboard'],
  ['all', 'All Offers'],
  ['create', 'Create New Offer'],
  ['service-specific', 'Service-Specific Offers'],
  ['redemptions', 'Redemption History'],
  ['analytics', 'Reports & Analytics'],
  ['settings', 'Offer Settings'],
]

export default function Offers() {
  const { query, navigate } = useRouter()
  const rawTab = query.get('tab') || 'dashboard'
  const tab = TABS.some(([id]) => id === rawTab) ? rawTab : 'dashboard'
  const [editingOffer, setEditingOffer] = useState(null)
  const [preset, setPreset] = useState(null)

  const goTab = (nextTab) => {
    if (nextTab !== 'create') {
      setEditingOffer(null)
      setPreset(null)
    }
    navigate(`/offers?tab=${nextTab}`, { replace: true })
  }

  const startCreate = (nextPreset = null) => {
    setEditingOffer(null)
    setPreset(nextPreset)
    navigate('/offers?tab=create', { replace: true })
  }

  const startEdit = (offer) => {
    setPreset(null)
    setEditingOffer(offer)
    navigate('/offers?tab=create', { replace: true })
  }

  return (
    <>
      <PageHeader
        title="Offers & Discounts"
        subtitle="Manage laundry-specific coupons, automatic promotions, service rules, redemptions and analytics."
      >
        {tab !== 'create' && (
          <button type="button" className="button button--blue" onClick={() => startCreate()}>
            + Create New Offer
          </button>
        )}
      </PageHeader>

      <Chips
        label="Offers & Discounts sections"
        options={TABS.map(([id, label]) => [
          id,
          id === 'create' && editingOffer ? 'Edit Offer' : label,
        ])}
        value={tab}
        onChange={goTab}
      />

      {tab === 'dashboard' && <OffersDashboard onNavigateTab={goTab} />}
      {tab === 'all' && <OffersList onCreate={startCreate} onEdit={startEdit} />}
      {tab === 'create' && (
        <OfferForm
          offer={editingOffer}
          preset={preset}
          onSaved={() => goTab('all')}
          onCancel={() => goTab('all')}
        />
      )}
      {tab === 'service-specific' && (
        <ServiceSpecificOffers onCreateForScope={startCreate} onEdit={startEdit} />
      )}
      {tab === 'redemptions' && <RedemptionHistory />}
      {tab === 'analytics' && <OfferAnalytics />}
      {tab === 'settings' && <OfferSettings />}
    </>
  )
}
