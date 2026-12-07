import { useCallback, useMemo, useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useSession } from '../context/session.jsx'
import { useAction, useDebounced, useResource } from '../hooks/hooks.js'
import Modal, { ConfirmModal } from '../components/Modal.jsx'
import { Badge, LoadState, PageHeader, Stale, Table, Toggle } from '../components/ui.jsx'
import {
  CatalogPagination,
  CatalogThumb,
  CatalogToolbar,
  ImageUploadField,
} from '../components/CatalogShared.jsx'
import { toSlug } from '../utils/catalogUtils.js'
import { formatRupees } from '../utils/utils.js'

export default function SubcategoryManagement() {
  const { query, navigate } = useRouter()
  const { request } = useSession()
  const [categoryFilter, setCategoryFilter] = useState(() => query.get('categoryId') || 'all')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const debouncedSearch = useDebounced(search, 250)

  const listPath = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), limit: '25' })
    if (categoryFilter && categoryFilter !== 'all') params.set('categoryId', categoryFilter)
    if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim())
    if (status !== 'all') params.set('status', status)
    return `/subcategories?${params}`
  }, [page, categoryFilter, debouncedSearch, status])

  const { data, error, stale, reload } = useResource(listPath)
  const [run, busy] = useAction()
  const [formState, setFormState] = useState(null)
  const [confirmState, setConfirmState] = useState(null)
  const [servicesView, setServicesView] = useState(null)

  if (!data) return <LoadState error={error} onRetry={reload} />

  const subcategories = data.subcategories ?? []
  const allCategories = data.categories ?? []
  const activeCategories = allCategories.filter((c) => c.status === 'active')

  const handleToggle = (sub) => {
    if (sub.status === 'active') {
      setConfirmState({ type: 'deactivate', subcategory: sub })
      return
    }
    toggleStatus(sub, 'active')
  }

  const toggleStatus = async (sub, nextStatus) => {
    const res = await run(`/subcategories/${sub.id}/status`, {
      method: 'PATCH',
      body: { status: nextStatus },
      message: `${sub.name} ${nextStatus === 'active' ? 'activated' : 'deactivated'}`,
    })
    if (res) {
      setConfirmState(null)
      reload()
    }
  }

  const deleteSubcategory = async (sub) => {
    const res = await run(`/subcategories/${sub.id}`, {
      method: 'DELETE',
      message: `${sub.name} deleted`,
    })
    if (res) {
      setConfirmState(null)
      reload()
    }
  }

  const openServices = async (sub) => {
    setServicesView({ subcategory: sub, loading: true, services: [], error: '' })
    try {
      const res = await request(`/subcategories/${sub.id}/services`)
      setServicesView({ subcategory: sub, loading: false, services: res.services ?? [], error: '' })
    } catch (err) {
      setServicesView({ subcategory: sub, loading: false, services: [], error: err.message })
    }
  }

  return (
    <>
      <PageHeader
        title="Subcategory Management"
        subtitle="Organize active service categories into clear subcategories for sellers."
      >
        <button
          type="button"
          className="button button--blue"
          disabled={activeCategories.length === 0}
          title={activeCategories.length === 0 ? 'Create an active parent category first' : undefined}
          onClick={() => setFormState({ mode: 'create', subcategory: null })}
        >
          + Add Subcategory
        </button>
      </PageHeader>
      <Stale error={error} />

      {activeCategories.length === 0 && (
        <div className="card block">
          <p className="hint">
            No active categories are available yet.{' '}
            <button type="button" className="text-button" onClick={() => navigate('/categories')}>
              Create or activate a category first ›
            </button>
          </p>
        </div>
      )}

      <CatalogToolbar
        search={search}
        onSearch={(v) => {
          setSearch(v)
          setPage(1)
        }}
        placeholder="Search subcategories..."
        status={status}
        onStatus={(next) => {
          setStatus(next)
          setPage(1)
        }}
      >
        <select
          className="catalog-filter-select"
          aria-label="Filter by parent category"
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value)
            setPage(1)
          }}
        >
          <option value="all">All parent categories</option>
          {allCategories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
              {cat.status !== 'active' ? ' (Inactive)' : ''}
            </option>
          ))}
        </select>
      </CatalogToolbar>

      {stale && <p className="hint">Updating subcategories...</p>}

      <Table
        columns={['Subcategory', 'Parent Category', 'Order', 'Seller Services', 'Status', 'Actions']}
        empty="No subcategories found."
      >
        {subcategories.map((sub) => (
          <tr key={sub.id}>
            <td>
              <div className="catalog-cell">
                <CatalogThumb item={sub} />
                <div>
                  <strong className="strong">{sub.name}</strong>
                  <p className="hint">/{sub.slug}</p>
                  {sub.description && <p className="hint">{sub.description}</p>}
                </div>
              </div>
            </td>
            <td>
              <div className="inline-actions">
                <span>{sub.categoryName || 'Unknown'}</span>
                {sub.categoryStatus !== 'active' && <Badge tone="amber">Parent Inactive</Badge>}
              </div>
            </td>
            <td>{sub.displayOrder ?? 0}</td>
            <td>
              <button type="button" className="text-button" onClick={() => openServices(sub)}>
                {sub.sellerServicesCount ?? 0}{' '}
                {sub.sellerServicesCount === 1 ? 'service' : 'services'} ›
              </button>
            </td>
            <td>
              <div className="inline-actions">
                <Toggle
                  on={sub.status === 'active'}
                  label={`${sub.name} active`}
                  disabled={busy}
                  onClick={() => handleToggle(sub)}
                />
                <Badge tone={sub.status === 'active' ? 'green' : 'grey'}>
                  {sub.status === 'active' ? 'Active' : 'Inactive'}
                </Badge>
              </div>
            </td>
            <td>
              <div className="inline-actions">
                <button
                  type="button"
                  className="button button--soft button--small"
                  onClick={() => setFormState({ mode: 'edit', subcategory: sub })}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="button button--danger-outline button--small"
                  disabled={busy}
                  onClick={() => setConfirmState({ type: 'delete', subcategory: sub })}
                >
                  Delete
                </button>
              </div>
            </td>
          </tr>
        ))}
      </Table>

      <CatalogPagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />

      {formState && (
        <SubcategoryFormModal
          mode={formState.mode}
          subcategory={formState.subcategory}
          defaultCategoryId={
            categoryFilter !== 'all' && activeCategories.some((c) => c.id === categoryFilter)
              ? categoryFilter
              : activeCategories[0]?.id || ''
          }
          allCategories={allCategories}
          activeCategories={activeCategories}
          busy={busy}
          onSubmit={async (formData) => {
            const res =
              formState.mode === 'edit'
                ? await run(`/subcategories/${formState.subcategory.id}`, {
                    method: 'PUT',
                    body: formData,
                    message: 'Subcategory updated',
                  })
                : await run('/subcategories', {
                    method: 'POST',
                    body: formData,
                    message: 'Subcategory created',
                  })
            if (res) {
              setFormState(null)
              reload()
            }
          }}
          onClose={() => setFormState(null)}
        />
      )}

      {confirmState?.type === 'deactivate' && (
        <ConfirmModal
          title={`Deactivate "${confirmState.subcategory.name}"?`}
          message="This subcategory will disappear from new seller service selections. Existing seller services and bookings remain preserved."
          confirmLabel="Deactivate Subcategory"
          danger
          busy={busy}
          onConfirm={() => toggleStatus(confirmState.subcategory, 'inactive')}
          onClose={() => setConfirmState(null)}
        />
      )}

      {confirmState?.type === 'delete' && (
        <ConfirmModal
          title={`Delete "${confirmState.subcategory.name}"?`}
          message="Permanent deletion succeeds only if no seller services or historical bookings reference this subcategory."
          confirmLabel="Delete permanently"
          danger
          busy={busy}
          onConfirm={() => deleteSubcategory(confirmState.subcategory)}
          onClose={() => setConfirmState(null)}
        />
      )}

      {servicesView && (
        <Modal
          title={`Seller services under ${servicesView.subcategory.name}`}
          wide
          onClose={() => setServicesView(null)}
        >
          {servicesView.loading ? (
            <LoadState />
          ) : servicesView.error ? (
            <p className="form-error">{servicesView.error}</p>
          ) : servicesView.services.length === 0 ? (
            <p className="hint">No seller services have been added under this subcategory yet.</p>
          ) : (
            <Table columns={['Shop', 'Item Name', 'Price', 'Status']} empty="">
              {servicesView.services.map((svc) => (
                <tr key={svc.id}>
                  <td>
                    <strong>{svc.sellerName}</strong>
                    {svc.sellerPhone && <p className="hint">{svc.sellerPhone}</p>}
                  </td>
                  <td>{svc.itemName}</td>
                  <td>{formatRupees(svc.price)}</td>
                  <td>
                    <Badge tone={svc.status === 'active' ? 'green' : 'grey'}>
                      {svc.status === 'active' ? 'Active' : 'Inactive'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </Modal>
      )}
    </>
  )
}

function SubcategoryFormModal({
  mode,
  subcategory,
  defaultCategoryId,
  allCategories,
  activeCategories,
  busy,
  onSubmit,
  onClose,
}) {
  const [categoryId, setCategoryId] = useState(subcategory?.categoryId ?? defaultCategoryId)
  const [name, setName] = useState(subcategory?.name ?? '')
  const [slug, setSlug] = useState(subcategory?.slug ?? '')
  const [slugTouched, setSlugTouched] = useState(Boolean(subcategory?.slug))
  const [description, setDescription] = useState(subcategory?.description ?? '')
  const [displayOrder, setDisplayOrder] = useState(String(subcategory?.displayOrder ?? 0))
  const [status, setStatus] = useState(subcategory?.status ?? 'active')
  const [uploadState, setUploadState] = useState({ file: null, removeImage: false, error: '' })
  const [formError, setFormError] = useState('')

  const handleImage = useCallback((next) => setUploadState(next), [])

  const currentParent = allCategories.find((c) => c.id === subcategory?.categoryId)
  const showInactiveCurrentParent =
    mode === 'edit' && currentParent && currentParent.status !== 'active'

  const submit = (event) => {
    event.preventDefault()
    const cleanName = name.trim()
    const cleanSlug = toSlug(slug || cleanName)
    if (!categoryId) {
      setFormError('Select a parent category')
      return
    }
    if (cleanName.length < 2 || cleanName.length > 60) {
      setFormError('Subcategory name must be between 2 and 60 characters')
      return
    }
    if (!cleanSlug) {
      setFormError('Enter a valid slug using letters or numbers')
      return
    }
    if (uploadState.error) {
      setFormError(uploadState.error)
      return
    }
    setFormError('')

    const body = new FormData()
    body.append('categoryId', categoryId)
    body.append('name', cleanName)
    body.append('slug', cleanSlug)
    body.append('description', description.trim())
    body.append('displayOrder', String(Math.max(0, Number(displayOrder) || 0)))
    body.append('status', status)
    if (uploadState.removeImage) body.append('removeImage', 'true')
    if (uploadState.file) body.append('image', uploadState.file)
    onSubmit(body)
  }

  return (
    <Modal title={mode === 'edit' ? `Edit ${subcategory.name}` : 'Create Subcategory'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          Parent Category
          <select required value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {!categoryId && <option value="">Select active category</option>}
            {showInactiveCurrentParent && (
              <option value={currentParent.id} disabled>
                {currentParent.name} (Inactive — current assignment)
              </option>
            )}
            {activeCategories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          Subcategory Name
          <input
            required
            minLength={2}
            maxLength={60}
            placeholder="e.g. Washing"
            value={name}
            onChange={(e) => {
              const next = e.target.value
              setName(next)
              if (!slugTouched) setSlug(toSlug(next))
            }}
          />
        </label>

        <label className="field">
          Slug
          <input
            required
            maxLength={80}
            placeholder="washing"
            value={slug}
            onChange={(e) => {
              setSlugTouched(true)
              setSlug(e.target.value)
            }}
          />
        </label>

        <label className="field">
          Description (optional)
          <textarea
            rows={2}
            maxLength={300}
            placeholder="Optional description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </label>

        <div className="split split--even">
          <label className="field">
            Display Order
            <input
              type="number"
              min={0}
              max={10000}
              value={displayOrder}
              onChange={(e) => setDisplayOrder(e.target.value)}
            />
          </label>
          <label className="field">
            Status
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
        </div>

        <ImageUploadField
          existingImageUrl={subcategory?.imageUrl}
          label="Subcategory Image / Icon (optional)"
          onChange={handleImage}
        />

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}

        <button type="submit" className="button button--blue button--block" disabled={busy}>
          {busy ? 'Saving...' : mode === 'edit' ? 'Save Changes' : 'Create Subcategory'}
        </button>
      </form>
    </Modal>
  )
}
