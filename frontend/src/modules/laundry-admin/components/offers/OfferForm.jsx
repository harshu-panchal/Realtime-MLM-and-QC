import { mediaUrl } from '../../api/api.js'
import { useEffect, useState } from 'react'
import { useAction, useResource } from '../../hooks/hooks.js'
import { formatRupees } from '../../utils/utils.js'
import { LoadState } from '../ui.jsx'
import { ELIGIBILITY_OPTIONS, OFFER_TYPES, WEEKDAYS } from './offerConstants.js'

const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const THEMES = [
  ['blue', 'Royal Blue'],
  ['green', 'Emerald Mint'],
  ['navy', 'Deep Navy'],
  ['amber', 'Warm Gold'],
]

function toDateInput(value) {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d)
}

function initialState(offer, preset) {
  const src = offer || preset || {}
  const offerType = src.offerType || 'percentage'
  const discountType =
    src.discountType ||
    (offerType === 'flat' ? 'flat' : offerType === 'buy_x_get_y' ? 'buy_x_get_y' : 'percent')

  return {
    name: src.name ?? '',
    code: src.code ?? '',
    description: src.description ?? '',
    bannerTheme: src.bannerTheme ?? 'blue',
    offerType,
    status: src.status ?? 'active',
    discountType,
    value: src.value ?? (discountType === 'flat' ? 50 : 20),
    maxDiscount: src.maxDiscount ?? '',
    minBookingAmount: src.minBookingAmount ?? 0,
    minEligibleAmount: src.minEligibleAmount ?? 0,
    applyToDelivery: Boolean(src.applyToDelivery),
    applyToPickup: Boolean(src.applyToPickup),
    autoApply: Boolean(src.autoApply || offerType === 'automatic'),
    stackable: Boolean(src.stackable),
    applyToAllServices:
      src.applyToAllServices !== undefined
        ? Boolean(src.applyToAllServices)
        : offerType !== 'service_specific' && offerType !== 'package_discount',
    applicableCategories: src.applicableCategories ?? [],
    applicableServices: src.applicableServices ?? [],
    applicablePackages: src.applicablePackages ?? [],
    eligibleGarments: src.eligibleGarments ?? [],
    serviceRules: {
      minWeightKg: src.serviceRules?.minWeightKg ?? 0,
      minGarmentQty: src.serviceRules?.minGarmentQty ?? 0,
      minShoePairs: src.serviceRules?.minShoePairs ?? 0,
      minPackageCount: src.serviceRules?.minPackageCount ?? 0,
    },
    quantityConfig: {
      minQty: src.quantityConfig?.minQty ?? 2,
      pricingUnit: src.quantityConfig?.pricingUnit ?? 'any',
      tiers: src.quantityConfig?.tiers ?? [],
    },
    buyXGetY: {
      buyQty: src.buyXGetY?.buyQty ?? 2,
      getQty: src.buyXGetY?.getQty ?? 1,
      getDiscountPercent: src.buyXGetY?.getDiscountPercent ?? 100,
      applyTo: src.buyXGetY?.applyTo ?? 'cheapest_eligible',
      rewardServiceId: src.buyXGetY?.rewardServiceId ?? '',
      repeatBundles: src.buyXGetY?.repeatBundles ?? true,
    },
    validity: {
      startDate: toDateInput(src.validity?.startDate),
      endDate: toDateInput(src.validity?.endDate),
      startTime: src.validity?.startTime ?? '',
      endTime: src.validity?.endTime ?? '',
      daysOfWeek: src.validity?.daysOfWeek ?? [],
    },
    customerEligibility: {
      type: src.customerEligibility?.type ?? (offerType === 'welcome' ? 'new' : 'all'),
      selectedCustomers: src.customerEligibility?.selectedCustomers ?? [],
      inactiveDays: src.customerEligibility?.inactiveDays ?? 30,
      missingServiceIds: src.customerEligibility?.missingServiceIds ?? [],
      missingCategories: src.customerEligibility?.missingCategories ?? [],
      newCustomerDays: src.customerEligibility?.newCustomerDays ?? 30,
    },
    usageLimits: {
      totalLimit: src.usageLimits?.totalLimit ?? '',
      perCustomerLimit: src.usageLimits?.perCustomerLimit ?? '',
      firstOrderOnly: Boolean(src.usageLimits?.firstOrderOnly || offerType === 'first_booking'),
    },
  }
}

export default function OfferForm({ offer, preset, onSaved, onCancel }) {
  const catalogRes = useResource('/catalog')
  const customersRes = useResource('/customers?limit=100')
  const [form, setForm] = useState(() => initialState(offer, preset))
  const [imageFile, setImageFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [removeImage, setRemoveImage] = useState(false)
  const [customerSearch, setCustomerSearch] = useState('')
  const [serviceSearch, setServiceSearch] = useState('')
  const [formError, setFormError] = useState('')
  const [run, busy] = useAction()

  useEffect(() => {
    setForm(initialState(offer, preset))
    setImageFile(null)
    setPreviewUrl('')
    setRemoveImage(false)
    setFormError('')
  }, [offer, preset])

  useEffect(() => {
    if (!imageFile) {
      setPreviewUrl('')
      return undefined
    }
    const url = URL.createObjectURL(imageFile)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [imageFile])

  if (!catalogRes.data) return <LoadState error={catalogRes.error} onRetry={catalogRes.reload} />

  const { categories, services, pricingModels } = catalogRes.data
  const customers = customersRes.data?.customers ?? []

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }))
  const setNested = (group, key, value) =>
    setForm((prev) => ({ ...prev, [group]: { ...prev[group], [key]: value } }))

  const toggleInArray = (arr, id) => (arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id])

  const handleOfferTypeChange = (nextType) => {
    setForm((prev) => {
      const next = { ...prev, offerType: nextType }
      if (nextType === 'flat') next.discountType = 'flat'
      else if (nextType === 'buy_x_get_y') next.discountType = 'buy_x_get_y'
      else if (prev.discountType === 'buy_x_get_y') next.discountType = 'percent'

      if (nextType === 'automatic') next.autoApply = true
      if (nextType === 'first_booking') {
        next.usageLimits = { ...prev.usageLimits, firstOrderOnly: true }
      }
      if (nextType === 'welcome' && prev.customerEligibility.type === 'all') {
        next.customerEligibility = { ...prev.customerEligibility, type: 'new' }
      }
      if (nextType === 'service_specific' || nextType === 'package_discount') {
        next.applyToAllServices = false
      }
      return next
    })
  }

  const chooseImage = (event) => {
    const file = event.target.files?.[0] ?? null
    if (file && file.size > MAX_IMAGE_BYTES) {
      event.target.value = ''
      setFormError('Offer banner image must be smaller than 2 MB')
      return
    }
    setFormError('')
    setImageFile(file)
    if (file) setRemoveImage(false)
  }

  const addTier = () => {
    const nextMin = (form.quantityConfig.tiers.at(-1)?.minQty ?? 1) + 2
    setNested('quantityConfig', 'tiers', [
      ...form.quantityConfig.tiers,
      { minQty: nextMin, discountType: 'percent', value: 10 },
    ])
  }

  const updateTier = (idx, field, val) => {
    const updated = form.quantityConfig.tiers.map((t, i) => (i === idx ? { ...t, [field]: val } : t))
    setNested('quantityConfig', 'tiers', updated)
  }

  const removeTier = (idx) => {
    setNested(
      'quantityConfig',
      'tiers',
      form.quantityConfig.tiers.filter((_, i) => i !== idx),
    )
  }

  const selectCategoryServices = (catId, selectAll) => {
    const catServices = services.filter((s) => s.category === catId)
    const ids = catServices.map((s) => s.id)
    setForm((prev) => ({
      ...prev,
      applicableServices: selectAll
        ? [...new Set([...prev.applicableServices, ...ids])]
        : prev.applicableServices.filter((id) => !ids.includes(id)),
    }))
  }

  const submit = async (event) => {
    event.preventDefault()
    setFormError('')

    if (!form.name.trim()) {
      setFormError('Enter an offer name')
      return
    }
    if (!form.autoApply && !form.code.trim()) {
      setFormError('Enter a coupon code (or mark the offer as automatic)')
      return
    }
    if (!form.applyToAllServices) {
      const count =
        form.applicableCategories.length +
        form.applicableServices.length +
        form.applicablePackages.length +
        form.eligibleGarments.length
      if (count === 0) {
        setFormError('Select at least one service, category, package, or garment')
        return
      }
    }

    const body = new FormData()
    body.append('name', form.name.trim())
    body.append('code', form.code.trim().toUpperCase())
    body.append('description', form.description.trim())
    body.append('bannerTheme', form.bannerTheme)
    body.append('offerType', form.offerType)
    body.append('status', form.status)
    body.append('discountType', form.discountType)
    body.append('value', String(form.discountType === 'buy_x_get_y' ? form.buyXGetY.getDiscountPercent : form.value))
    if (form.maxDiscount !== '' && form.maxDiscount !== null) {
      body.append('maxDiscount', String(form.maxDiscount))
    }
    body.append('minBookingAmount', String(form.minBookingAmount || 0))
    body.append('minEligibleAmount', String(form.minEligibleAmount || 0))
    body.append('applyToDelivery', String(form.applyToDelivery))
    body.append('applyToPickup', String(form.applyToPickup))
    body.append('autoApply', String(form.autoApply))
    body.append('stackable', String(form.stackable))
    body.append('applyToAllServices', String(form.applyToAllServices))
    body.append('applicableCategories', JSON.stringify(form.applicableCategories))
    body.append('applicableServices', JSON.stringify(form.applicableServices))
    body.append('applicablePackages', JSON.stringify(form.applicablePackages))
    body.append('eligibleGarments', JSON.stringify(form.eligibleGarments))
    body.append('serviceRules', JSON.stringify(form.serviceRules))
    body.append('quantityConfig', JSON.stringify(form.quantityConfig))
    body.append('buyXGetY', JSON.stringify(form.buyXGetY))
    body.append('validity', JSON.stringify(form.validity))
    body.append('customerEligibility', JSON.stringify(form.customerEligibility))
    body.append(
      'usageLimits',
      JSON.stringify({
        totalLimit: form.usageLimits.totalLimit ? Number(form.usageLimits.totalLimit) : null,
        perCustomerLimit: form.usageLimits.perCustomerLimit ? Number(form.usageLimits.perCustomerLimit) : null,
        firstOrderOnly: Boolean(form.usageLimits.firstOrderOnly),
      }),
    )
    if (removeImage) body.append('removeImage', 'true')
    if (imageFile) body.append('bannerImage', imageFile)

    const res = offer?.id
      ? await run(`/offers/${offer.id}`, { method: 'PUT', body, message: 'Offer updated' })
      : await run('/offers', { method: 'POST', body, message: 'Offer created' })

    if (res) onSaved()
  }

  const activeBannerSrc = previewUrl || (!removeImage && offer?.bannerUrl ? mediaUrl(offer.bannerUrl) : '')
  const packageServices = services.filter((s) => s.pricingModel === 'pack' || s.category === 'packages')
  const garmentServices = services.filter((s) => s.pricingModel === 'piece')
  const filteredCustomers = customers.filter((c) => {
    const q = customerSearch.trim().toLowerCase()
    if (!q) return true
    return c.name.toLowerCase().includes(q) || c.phone.includes(q)
  })

  return (
    <form className="offer-builder" onSubmit={submit}>
      <div className="offer-builder__main">
        {/* 1. Basic Information */}
        <section className="card block form">
          <h2>Basic Information</h2>
          <div className="offer-form-grid">
            <label className="field">
              Offer name
              <input
                maxLength={80}
                required
                placeholder="e.g. Monsoon Wash & Iron 20% Off"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
              />
            </label>
            <label className="field">
              Coupon code {form.autoApply ? '(optional for auto-apply)' : ''}
              <input
                maxLength={24}
                placeholder="e.g. LAUNDRY20"
                value={form.code}
                onChange={(e) => set('code', e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
              />
            </label>
            <label className="field">
              Offer type
              <select value={form.offerType} onChange={(e) => handleOfferTypeChange(e.target.value)}>
                {OFFER_TYPES.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Status
              <select value={form.status} onChange={(e) => set('status', e.target.value)}>
                <option value="active">Active</option>
                <option value="scheduled">Scheduled</option>
                <option value="inactive">Paused / Inactive</option>
              </select>
            </label>
          </div>

          <label className="field">
            Description
            <textarea
              rows={2}
              maxLength={300}
              placeholder="Save 20% up to ₹100 on Wash & Fold and Wash & Iron orders above ₹299"
              value={form.description}
              onChange={(e) => set('description', e.target.value)}
            />
          </label>

          <div className="offer-form-grid">
            <label className="field">
              Banner colour theme
              <select value={form.bannerTheme} onChange={(e) => set('bannerTheme', e.target.value)}>
                {THEMES.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Offer banner image (optional, JPG/PNG/WEBP up to 2 MB)
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseImage} />
            </label>
          </div>

          {offer?.bannerUrl && !imageFile && (
            <label className="check">
              <input type="checkbox" checked={removeImage} onChange={(e) => setRemoveImage(e.target.checked)} />
              Remove current banner image
            </label>
          )}

          <div className="offer-check-row">
            <label className="check">
              <input
                type="checkbox"
                checked={form.autoApply}
                disabled={form.offerType === 'automatic'}
                onChange={(e) => set('autoApply', e.target.checked)}
              />
              Auto-apply eligible offer at checkout
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={form.stackable}
                onChange={(e) => set('stackable', e.target.checked)}
              />
              Eligible for stacking (when enabled in Offer Settings)
            </label>
          </div>
        </section>

        {/* 2. Discount Configuration */}
        <section className="card block form">
          <h2>Discount Configuration</h2>
          <div className="offer-form-grid">
            <label className="field">
              Discount calculation mode
              <select
                value={form.discountType}
                disabled={form.offerType === 'buy_x_get_y'}
                onChange={(e) => set('discountType', e.target.value)}
              >
                <option value="percent">Percentage discount (%)</option>
                <option value="flat">Flat discount (₹)</option>
                <option value="buy_x_get_y">Buy X Get Y</option>
              </select>
            </label>

            {form.discountType !== 'buy_x_get_y' && (
              <label className="field">
                {form.discountType === 'percent' ? 'Percentage off (%)' : 'Flat discount amount (₹)'}
                <input
                  type="number"
                  min={1}
                  max={form.discountType === 'percent' ? 100 : 100000}
                  required
                  value={form.value}
                  onChange={(e) => set('value', e.target.value)}
                />
              </label>
            )}

            <label className="field">
              Maximum discount cap (₹, blank = no cap)
              <input
                type="number"
                min={1}
                placeholder="e.g. 100"
                value={form.maxDiscount}
                onChange={(e) => set('maxDiscount', e.target.value)}
              />
            </label>

            <label className="field">
              Minimum whole booking amount (₹)
              <input
                type="number"
                min={0}
                value={form.minBookingAmount}
                onChange={(e) => set('minBookingAmount', e.target.value)}
              />
            </label>

            <label className="field">
              Minimum eligible service amount (₹)
              <input
                type="number"
                min={0}
                value={form.minEligibleAmount}
                onChange={(e) => set('minEligibleAmount', e.target.value)}
              />
            </label>
          </div>

          {form.offerType === 'quantity_based' && (
            <div className="offer-subbox">
              <h3>Quantity-Based Discount Rules</h3>
              <div className="offer-form-grid">
                <label className="field">
                  Minimum eligible quantity
                  <input
                    type="number"
                    min={1}
                    value={form.quantityConfig.minQty}
                    onChange={(e) => setNested('quantityConfig', 'minQty', Number(e.target.value))}
                  />
                </label>
                <label className="field">
                  Measured unit
                  <select
                    value={form.quantityConfig.pricingUnit}
                    onChange={(e) => setNested('quantityConfig', 'pricingUnit', e.target.value)}
                  >
                    <option value="any">Any eligible units</option>
                    <option value="piece">Garments (per piece)</option>
                    <option value="kg">Weight (per kg)</option>
                    <option value="pack">Packages</option>
                    <option value="pair">Shoe pairs</option>
                  </select>
                </label>
              </div>
              <div style={{ marginTop: 12 }}>
                <div className="card__head">
                  <strong>Tiered Quantity Slabs (optional)</strong>
                  <button type="button" className="button button--soft button--small" onClick={addTier}>
                    + Add tier
                  </button>
                </div>
                {form.quantityConfig.tiers.map((tier, idx) => (
                  <div key={idx} className="offer-tier-row">
                    <input
                      type="number"
                      min={1}
                      aria-label="Tier min qty"
                      value={tier.minQty}
                      onChange={(e) => updateTier(idx, 'minQty', Number(e.target.value))}
                    />
                    <select
                      value={tier.discountType}
                      onChange={(e) => updateTier(idx, 'discountType', e.target.value)}
                    >
                      <option value="percent">% off</option>
                      <option value="flat">₹ flat off</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      aria-label="Tier value"
                      value={tier.value}
                      onChange={(e) => updateTier(idx, 'value', Number(e.target.value))}
                    />
                    <button type="button" className="button button--danger-outline button--small" onClick={() => removeTier(idx)}>
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(form.offerType === 'buy_x_get_y' || form.discountType === 'buy_x_get_y') && (
            <div className="offer-subbox">
              <h3>Buy X Get Y Configuration</h3>
              <div className="offer-form-grid">
                <label className="field">
                  Buy quantity (X)
                  <input
                    type="number"
                    min={1}
                    value={form.buyXGetY.buyQty}
                    onChange={(e) => setNested('buyXGetY', 'buyQty', Number(e.target.value))}
                  />
                </label>
                <label className="field">
                  Get quantity (Y)
                  <input
                    type="number"
                    min={1}
                    value={form.buyXGetY.getQty}
                    onChange={(e) => setNested('buyXGetY', 'getQty', Number(e.target.value))}
                  />
                </label>
                <label className="field">
                  Discount % on Y items (100 = Free)
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={form.buyXGetY.getDiscountPercent}
                    onChange={(e) => setNested('buyXGetY', 'getDiscountPercent', Number(e.target.value))}
                  />
                </label>
                <label className="field">
                  Reward target
                  <select
                    value={form.buyXGetY.applyTo}
                    onChange={(e) => setNested('buyXGetY', 'applyTo', e.target.value)}
                  >
                    <option value="cheapest_eligible">Cheapest eligible item(s)</option>
                    <option value="specific_service">Specific reward service</option>
                  </select>
                </label>
                {form.buyXGetY.applyTo === 'specific_service' && (
                  <label className="field">
                    Reward service
                    <select
                      value={form.buyXGetY.rewardServiceId}
                      onChange={(e) => setNested('buyXGetY', 'rewardServiceId', e.target.value)}
                    >
                      <option value="">Select service</option>
                      {services.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({categories[s.category]})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </div>
          )}

          <div className="offer-check-row">
            <label className="check">
              <input
                type="checkbox"
                checked={form.applyToDelivery}
                onChange={(e) => set('applyToDelivery', e.target.checked)}
              />
              Also discount delivery fee (off by default)
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={form.applyToPickup}
                onChange={(e) => set('applyToPickup', e.target.checked)}
              />
              Also discount pickup charges (off by default)
            </label>
          </div>
        </section>

        {/* 3. Service-Specific Selection */}
        <section className="card block form">
          <div className="card__head">
            <div>
              <h2>Service-Specific Eligibility</h2>
              <p className="hint">
                Select all laundry services or target exact categories, services, packages, and garments from your catalogue.
              </p>
            </div>
          </div>

          <div className="offer-check-row">
            <label className="check">
              <input
                type="radio"
                name="serviceScope"
                checked={form.applyToAllServices}
                onChange={() => set('applyToAllServices', true)}
              />
              All services
            </label>
            <label className="check">
              <input
                type="radio"
                name="serviceScope"
                checked={!form.applyToAllServices}
                onChange={() => set('applyToAllServices', false)}
              />
              Selected categories, services, packages &amp; garments
            </label>
          </div>

          {!form.applyToAllServices && (
            <div className="offer-subbox">
              <h3>Categories</h3>
              <div className="offer-check-grid">
                {Object.entries(categories).map(([catId, label]) => (
                  <label key={catId} className="check">
                    <input
                      type="checkbox"
                      checked={form.applicableCategories.includes(catId)}
                      onChange={() => set('applicableCategories', toggleInArray(form.applicableCategories, catId))}
                    />
                    {label}
                  </label>
                ))}
              </div>

              <div className="card__head" style={{ marginTop: 18 }}>
                <h3>Individual Services &amp; Garments</h3>
                <input
                  type="search"
                  className="search"
                  style={{ maxWidth: 240, height: 38 }}
                  placeholder="Filter services..."
                  value={serviceSearch}
                  onChange={(e) => setServiceSearch(e.target.value)}
                />
              </div>

              <div className="offer-service-groups">
                {Object.entries(categories).map(([catId, label]) => {
                  const catServices = services.filter(
                    (s) =>
                      s.category === catId &&
                      (!serviceSearch.trim() || s.name.toLowerCase().includes(serviceSearch.trim().toLowerCase())),
                  )
                  if (!catServices.length) return null
                  return (
                    <div key={catId} className="offer-service-group">
                      <div className="card__head">
                        <strong>{label}</strong>
                        <div className="row-actions">
                          <button type="button" className="link" onClick={() => selectCategoryServices(catId, true)}>
                            Select all
                          </button>
                          <button type="button" className="link" onClick={() => selectCategoryServices(catId, false)}>
                            Clear
                          </button>
                        </div>
                      </div>
                      <div className="offer-check-grid">
                        {catServices.map((s) => (
                          <label key={s.id} className="check">
                            <input
                              type="checkbox"
                              checked={form.applicableServices.includes(s.id)}
                              onChange={() => set('applicableServices', toggleInArray(form.applicableServices, s.id))}
                            />
                            <span>
                              {s.name} <small className="hint">({formatRupees(s.price)}/{s.pricingModel})</small>
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>

              {packageServices.length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <h3>Specific Service Packages</h3>
                  <div className="offer-check-grid">
                    {packageServices.map((p) => (
                      <label key={p.id} className="check">
                        <input
                          type="checkbox"
                          checked={form.applicablePackages.includes(p.id)}
                          onChange={() => set('applicablePackages', toggleInArray(form.applicablePackages, p.id))}
                        />
                        {p.name} ({formatRupees(p.price)})
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {garmentServices.length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <h3>Eligible Individual Garments (optional fine-grain lock)</h3>
                  <div className="offer-check-grid">
                    {garmentServices.map((g) => (
                      <label key={g.id} className="check">
                        <input
                          type="checkbox"
                          checked={form.eligibleGarments.includes(g.id)}
                          onChange={() => set('eligibleGarments', toggleInArray(form.eligibleGarments, g.id))}
                        />
                        {g.name} ({categories[g.category]})
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <h3>Laundry Service-Specific Conditions</h3>
          <div className="offer-form-grid">
            <label className="field">
              Min KG (weight-based laundry)
              <input
                type="number"
                min={0}
                step="0.5"
                value={form.serviceRules.minWeightKg}
                onChange={(e) => setNested('serviceRules', 'minWeightKg', Number(e.target.value))}
              />
            </label>
            <label className="field">
              Min garment quantity (per piece)
              <input
                type="number"
                min={0}
                value={form.serviceRules.minGarmentQty}
                onChange={(e) => setNested('serviceRules', 'minGarmentQty', Number(e.target.value))}
              />
            </label>
            <label className="field">
              Min pairs (shoe cleaning)
              <input
                type="number"
                min={0}
                value={form.serviceRules.minShoePairs}
                onChange={(e) => setNested('serviceRules', 'minShoePairs', Number(e.target.value))}
              />
            </label>
            <label className="field">
              Min package count
              <input
                type="number"
                min={0}
                value={form.serviceRules.minPackageCount}
                onChange={(e) => setNested('serviceRules', 'minPackageCount', Number(e.target.value))}
              />
            </label>
          </div>
        </section>

        {/* 4. Validity */}
        <section className="card block form">
          <h2>Validity Schedule</h2>
          <div className="offer-form-grid">
            <label className="field">
              Start date (optional)
              <input
                type="date"
                value={form.validity.startDate}
                onChange={(e) => setNested('validity', 'startDate', e.target.value)}
              />
            </label>
            <label className="field">
              End date (optional)
              <input
                type="date"
                value={form.validity.endDate}
                onChange={(e) => setNested('validity', 'endDate', e.target.value)}
              />
            </label>
            <label className="field">
              Start time (IST, optional)
              <input
                type="time"
                value={form.validity.startTime}
                onChange={(e) => setNested('validity', 'startTime', e.target.value)}
              />
            </label>
            <label className="field">
              End time (IST, optional)
              <input
                type="time"
                value={form.validity.endTime}
                onChange={(e) => setNested('validity', 'endTime', e.target.value)}
              />
            </label>
          </div>
          <div>
            <span className="field" style={{ marginBottom: 8 }}>
              Selected days of the week (leave empty for all days)
            </span>
            <div className="chips" style={{ marginBottom: 0 }}>
              {WEEKDAYS.map(([dayNum, label]) => (
                <button
                  key={dayNum}
                  type="button"
                  aria-pressed={form.validity.daysOfWeek.includes(dayNum)}
                  onClick={() =>
                    setNested('validity', 'daysOfWeek', toggleInArray(form.validity.daysOfWeek, dayNum))
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Customer Eligibility & Usage Restrictions */}
        <section className="card block form">
          <h2>Customer Eligibility &amp; Usage Limits</h2>
          <div className="offer-form-grid">
            <label className="field">
              Target customers
              <select
                value={form.customerEligibility.type}
                onChange={(e) => setNested('customerEligibility', 'type', e.target.value)}
              >
                {ELIGIBILITY_OPTIONS.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>

            {form.customerEligibility.type === 'new' && (
              <label className="field">
                Joined within days (0 = any zero-order customer)
                <input
                  type="number"
                  min={0}
                  value={form.customerEligibility.newCustomerDays}
                  onChange={(e) => setNested('customerEligibility', 'newCustomerDays', Number(e.target.value))}
                />
              </label>
            )}

            {form.customerEligibility.type === 'inactive_recent' && (
              <label className="field">
                No bookings in last (days)
                <input
                  type="number"
                  min={1}
                  value={form.customerEligibility.inactiveDays}
                  onChange={(e) => setNested('customerEligibility', 'inactiveDays', Number(e.target.value))}
                />
              </label>
            )}
          </div>

          {form.customerEligibility.type === 'selected' && (
            <div className="offer-subbox">
              <div className="card__head">
                <strong>Select Customers ({form.customerEligibility.selectedCustomers.length} selected)</strong>
                <input
                  type="search"
                  className="search"
                  style={{ maxWidth: 240, height: 38 }}
                  placeholder="Search name or phone..."
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                />
              </div>
              <div className="offer-customer-picker">
                {filteredCustomers.slice(0, 40).map((c) => (
                  <label key={c.id} className="check">
                    <input
                      type="checkbox"
                      checked={form.customerEligibility.selectedCustomers.includes(c.id)}
                      onChange={() =>
                        setNested(
                          'customerEligibility',
                          'selectedCustomers',
                          toggleInArray(form.customerEligibility.selectedCustomers, c.id),
                        )
                      }
                    />
                    <span>
                      {c.name} <small className="hint">({c.phone})</small>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {form.customerEligibility.type === 'missing_service' && (
            <div className="offer-subbox">
              <strong>Customers who have NEVER booked these categories or services:</strong>
              <div className="offer-check-grid" style={{ marginTop: 10 }}>
                {Object.entries(categories).map(([catId, label]) => (
                  <label key={catId} className="check">
                    <input
                      type="checkbox"
                      checked={form.customerEligibility.missingCategories.includes(catId)}
                      onChange={() =>
                        setNested(
                          'customerEligibility',
                          'missingCategories',
                          toggleInArray(form.customerEligibility.missingCategories, catId),
                        )
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
              <div className="offer-check-grid" style={{ marginTop: 12 }}>
                {services.map((s) => (
                  <label key={s.id} className="check">
                    <input
                      type="checkbox"
                      checked={form.customerEligibility.missingServiceIds.includes(s.id)}
                      onChange={() =>
                        setNested(
                          'customerEligibility',
                          'missingServiceIds',
                          toggleInArray(form.customerEligibility.missingServiceIds, s.id),
                        )
                      }
                    />
                    {s.name} ({pricingModels[s.pricingModel]})
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="offer-form-grid">
            <label className="field">
              Total redemption limit (blank = unlimited)
              <input
                type="number"
                min={1}
                placeholder="Unlimited"
                value={form.usageLimits.totalLimit}
                onChange={(e) => setNested('usageLimits', 'totalLimit', e.target.value)}
              />
            </label>
            <label className="field">
              Per-customer usage limit (blank = unlimited)
              <input
                type="number"
                min={1}
                placeholder="Unlimited"
                value={form.usageLimits.perCustomerLimit}
                onChange={(e) => setNested('usageLimits', 'perCustomerLimit', e.target.value)}
              />
            </label>
          </div>

          <label className="check">
            <input
              type="checkbox"
              checked={form.usageLimits.firstOrderOnly}
              disabled={form.offerType === 'first_booking'}
              onChange={(e) => setNested('usageLimits', 'firstOrderOnly', e.target.checked)}
            />
            First-order-only restriction
          </label>
        </section>

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}

        <div className="row-actions">
          <button type="submit" className="button button--blue" disabled={busy}>
            {busy ? 'Saving...' : offer?.id ? 'Save offer changes' : 'Create offer'}
          </button>
          <button type="button" className="button button--outline" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>

      {/* Live Preview Sidebar */}
      <aside className="card block offer-preview-panel">
        <h3>Customer Offer Card Preview</h3>
        <p className="hint" style={{ marginBottom: 14 }}>
          Live preview of how this promotion appears in the customer application.
        </p>
        <div className={`banner-preview banner-preview--${form.bannerTheme === 'amber' ? 'navy' : form.bannerTheme}`}>
          {activeBannerSrc && <img src={activeBannerSrc} alt="" />}
          <div>
            <span>{form.code || (form.autoApply ? 'AUTO APPLIED' : 'COUPON')}</span>
            <strong>
              {form.name || 'Your offer title'}
            </strong>
            <p>
              {form.description ||
                (form.discountType === 'buy_x_get_y'
                  ? `Buy ${form.buyXGetY.buyQty} Get ${form.buyXGetY.getQty}`
                  : `${form.discountType === 'flat' ? `₹${form.value}` : `${form.value}%`} off${form.maxDiscount ? ` up to ₹${form.maxDiscount}` : ''}`)}
            </p>
          </div>
        </div>
        <dl className="facts" style={{ marginTop: 16 }}>
          <div>
            <dt>Scope:</dt>
            <dd>
              {form.applyToAllServices
                ? 'All services'
                : `${form.applicableCategories.length} categories, ${form.applicableServices.length + form.applicablePackages.length + form.eligibleGarments.length} items`}
            </dd>
          </div>
          <div>
            <dt>Minimums:</dt>
            <dd>
              {[
                form.minBookingAmount > 0 && `Order ₹${form.minBookingAmount}`,
                form.minEligibleAmount > 0 && `Eligible ₹${form.minEligibleAmount}`,
                form.serviceRules.minWeightKg > 0 && `${form.serviceRules.minWeightKg} kg`,
                form.serviceRules.minGarmentQty > 0 && `${form.serviceRules.minGarmentQty} pcs`,
                form.serviceRules.minShoePairs > 0 && `${form.serviceRules.minShoePairs} pairs`,
              ]
                .filter(Boolean)
                .join(' · ') || 'None'}
            </dd>
          </div>
          <div>
            <dt>Eligibility:</dt>
            <dd>{ELIGIBILITY_OPTIONS.find(([k]) => k === form.customerEligibility.type)?.[1]}</dd>
          </div>
        </dl>
      </aside>
    </form>
  )
}
