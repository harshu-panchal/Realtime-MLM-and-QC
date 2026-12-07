import { useCallback, useMemo, useState } from 'react'
import { useRouter } from '../routes/router.jsx'
import { useSession } from '../context/session.jsx'
import { useAction, useDebounced, useResource } from '../hooks/hooks.js'
import Modal, { ConfirmModal } from '../components/Modal.jsx'
import { Badge, LoadState, PageHeader, Stale, Stats, Table, Toggle } from '../components/ui.jsx'
import {
  CatalogPagination,
  CatalogThumb,
  CatalogToolbar,
  ImageUploadField,
} from '../components/CatalogShared.jsx'
import { toSlug } from '../utils/catalogUtils.js'

export default function CategoryManagement() {
  const { navigate } = useRouter()
  const { request } = useSession()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const debouncedSearch = useDebounced(search, 250)

  const listPath = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), limit: '25' })
    if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim())
    if (status !== 'all') params.set('status', status)
    return `/categories?${params}`
  }, [page, debouncedSearch, status])

  const { data, error, stale, reload } = useResource(listPath)
  const [run, busy] = useAction()
  // null | { mode: 'create' | 'edit', category }
  const [formState, setFormState] = useState(null)
  // { type: 'deactivate' | 'delete', category }
  const [confirmState, setConfirmState] = useState(null)
  const [migration, setMigration] = useState(null)

  if (!data) return <LoadState error={error} onRetry={reload} />

  const categories = data.categories ?? []
  const activeCount = categories.filter((c) => c.status === 'active').length
  const totalSubs = categories.reduce((sum, c) => sum + (c.subcategoriesCount ?? 0), 0)
  const totalServices = categories.reduce((sum, c) => sum + (c.sellerServicesCount ?? 0), 0)

  const handleToggle = (category) => {
    if (category.status === 'active') {
      setConfirmState({ type: 'deactivate', category })
      return
    }
    toggleCategoryStatus(category, 'active')
  }

  const toggleCategoryStatus = async (category, nextStatus) => {
    const res = await run(`/categories/${category.id}/status`, {
      method: 'PATCH',
      body: { status: nextStatus },
      message: `${category.name} ${nextStatus === 'active' ? 'activated' : 'deactivated'}`,
    })
    if (res) {
      setConfirmState(null)
      reload()
    }
  }

  const deleteCategory = async (category) => {
    const res = await run(`/categories/${category.id}`, {
      method: 'DELETE',
      message: `${category.name} deleted`,
    })
    if (res) {
      setConfirmState(null)
      reload()
    }
  }

  const openMigration = async () => {
    try {
      const report = await request('/categories/migration/report')
      setMigration({ report, running: false, result: null })
    } catch (err) {
      setMigration({ error: err.message })
    }
  }

  const executeMigration = async () => {
    setMigration((m) => ({ ...m, running: true }))
    const res = await run('/categories/migration/run', {
      method: 'POST',
      body: { dryRun: false },
      message: (r) => `Migrated ${r.migratedCount} legacy service(s)`,
    })
    if (res) {
      const report = await request('/categories/migration/report').catch(() => null)
      setMigration({ report, result: res, running: false })
      reload()
    } else {
      setMigration((m) => ({ ...m, running: false }))
    }
  }

  return (
    <>
      <PageHeader
        title="Category Management"
        subtitle="Create and govern top-level service categories for sellers and customers."
      >
        <div className="inline-actions">
          <button type="button" className="button button--outline" onClick={openMigration}>
            Legacy migration
          </button>
          <button
            type="button"
            className="button button--blue"
            onClick={() => setFormState({ mode: 'create', category: null })}
          >
            + Add Category
          </button>
        </div>
      </PageHeader>
      <Stale error={error} />

      <Stats
        items={[
          { label: 'Categories', value: data.total ?? categories.length },
          { label: 'Active (page)', value: activeCount },
          { label: 'Subcategories (page)', value: totalSubs },
          { label: 'Seller services (page)', value: totalServices },
        ]}
      />

      <CatalogToolbar
        search={search}
        onSearch={(v) => {
          setSearch(v)
          setPage(1)
        }}
        placeholder="Search categories by name or slug..."
        status={status}
        onStatus={(next) => {
          setStatus(next)
          setPage(1)
        }}
      />

      {stale && <p className="hint">Updating category list...</p>}

      <Table
        columns={['Category', 'Order', 'Subcategories', 'Seller services', 'Status', 'Actions']}
        empty="No categories match your filters. Create your first category to get started."
      >
        {categories.map((cat) => (
          <tr key={cat.id}>
            <td>
              <div className="catalog-cell">
                <CatalogThumb item={cat} />
                <div>
                  <strong className="strong">{cat.name}</strong>
                  <p className="hint">/{cat.slug}</p>
                  {cat.description && <p className="hint">{cat.description}</p>}
                </div>
              </div>
            </td>
            <td>{cat.displayOrder ?? 0}</td>
            <td>
              <button
                type="button"
                className="text-button"
                onClick={() => navigate(`/subcategories?categoryId=${cat.id}`)}
              >
                {cat.subcategoriesCount ?? 0}{' '}
                {cat.subcategoriesCount === 1 ? 'subcategory' : 'subcategories'} ›
              </button>
            </td>
            <td>{cat.sellerServicesCount ?? 0}</td>
            <td>
              <div className="inline-actions">
                <Toggle
                  on={cat.status === 'active'}
                  label={`${cat.name} active`}
                  disabled={busy}
                  onClick={() => handleToggle(cat)}
                />
                <Badge tone={cat.status === 'active' ? 'green' : 'grey'}>
                  {cat.status === 'active' ? 'Active' : 'Inactive'}
                </Badge>
              </div>
            </td>
            <td>
              <div className="inline-actions">
                <button
                  type="button"
                  className="button button--soft button--small"
                  onClick={() => setFormState({ mode: 'edit', category: cat })}
                >
                  Edit
                </button>
                <button
                  type="button"
                  className="button button--danger-outline button--small"
                  disabled={busy}
                  onClick={() => setConfirmState({ type: 'delete', category: cat })}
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
        <CategoryFormModal
          mode={formState.mode}
          category={formState.category}
          busy={busy}
          onSubmit={async (formData) => {
            const res =
              formState.mode === 'edit'
                ? await run(`/categories/${formState.category.id}`, {
                    method: 'PUT',
                    body: formData,
                    message: 'Category updated',
                  })
                : await run('/categories', {
                    method: 'POST',
                    body: formData,
                    message: 'Category created',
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
          title={`Deactivate "${confirmState.category.name}"?`}
          message="Sellers will no longer see this category or any of its subcategories when adding services. Existing seller services and historical bookings remain intact."
          confirmLabel="Deactivate Category"
          danger
          busy={busy}
          onConfirm={() => toggleCategoryStatus(confirmState.category, 'inactive')}
          onClose={() => setConfirmState(null)}
        />
      )}

      {confirmState?.type === 'delete' && (
        <ConfirmModal
          title={`Delete "${confirmState.category.name}"?`}
          message="Permanent deletion succeeds only if no subcategories, seller services, or historical bookings depend on this category."
          confirmLabel="Delete permanently"
          danger
          busy={busy}
          onConfirm={() => deleteCategory(confirmState.category)}
          onClose={() => setConfirmState(null)}
        />
      )}

      {migration && (
        <Modal title="Legacy Seller Services Migration" wide onClose={() => setMigration(null)}>
          {migration.error ? (
            <p className="form-error">{migration.error}</p>
          ) : (
            <div className="form">
              <p className="hint">
                Unambiguously matches legacy seller categories/items to centralized Admin Categories &amp;
                Subcategories while keeping unmatched records untouched for manual review.
              </p>
              {migration.report && (
                <div className="catalog-summary-grid">
                  <div className="card block">
                    <strong>{migration.report.alreadyMigrated}</strong>
                    <span className="hint">Already migrated</span>
                  </div>
                  <div className="card block">
                    <strong>{migration.report.ready.length}</strong>
                    <span className="hint">Ready (unambiguous)</span>
                  </div>
                  <div className="card block">
                    <strong>{migration.report.needsReview.length}</strong>
                    <span className="hint">Needs manual review</span>
                  </div>
                </div>
              )}
              {migration.result && (
                <p className="hint">
                  Completed: migrated {migration.result.migratedCount} record(s).{' '}
                  {migration.result.needsReviewCount} unmatched item(s) kept intact.
                </p>
              )}
              {migration.report?.needsReview?.length > 0 && (
                <div>
                  <h3>Records needing manual review</h3>
                  <ul className="list">
                    {migration.report.needsReview.slice(0, 10).map((row) => (
                      <li key={row.itemId}>
                        <div>
                          <strong>
                            {row.shopName}: {row.legacyCategoryName} → {row.itemName} (₹{row.price})
                          </strong>
                          <p>{row.reason}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="inline-actions">
                <button
                  type="button"
                  className="button button--blue"
                  disabled={migration.running || !migration.report?.ready?.length}
                  onClick={executeMigration}
                >
                  {migration.running
                    ? 'Migrating...'
                    : `Migrate ${migration.report?.ready?.length ?? 0} unambiguous item(s)`}
                </button>
                <button type="button" className="button button--soft" onClick={() => setMigration(null)}>
                  Close
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </>
  )
}

function CategoryFormModal({ mode, category, busy, onSubmit, onClose }) {
  const [name, setName] = useState(category?.name ?? '')
  const [slug, setSlug] = useState(category?.slug ?? '')
  const [slugTouched, setSlugTouched] = useState(Boolean(category?.slug))
  const [description, setDescription] = useState(category?.description ?? '')
  const [displayOrder, setDisplayOrder] = useState(String(category?.displayOrder ?? 0))
  const [status, setStatus] = useState(category?.status ?? 'active')
  const [uploadState, setUploadState] = useState({ file: null, removeImage: false, error: '' })
  const [formError, setFormError] = useState('')

  const handleImage = useCallback((next) => setUploadState(next), [])

  const submit = (event) => {
    event.preventDefault()
    const cleanName = name.trim()
    const cleanSlug = toSlug(slug || cleanName)
    if (cleanName.length < 2 || cleanName.length > 60) {
      setFormError('Category name must be between 2 and 60 characters')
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
    <Modal title={mode === 'edit' ? `Edit ${category.name}` : 'Create Category'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label className="field">
          Category Name
          <input
            required
            minLength={2}
            maxLength={60}
            placeholder="e.g. Laundry"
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
            placeholder="laundry"
            value={slug}
            onChange={(e) => {
              setSlugTouched(true)
              setSlug(e.target.value)
            }}
          />
        </label>

        <label className="field">
          Description
          <textarea
            rows={2}
            maxLength={300}
            placeholder="Optional summary shown to admins & teams"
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

        <ImageUploadField existingImageUrl={category?.imageUrl} label="Category Image / Icon" onChange={handleImage} />

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}

        <button type="submit" className="button button--blue button--block" disabled={busy}>
          {busy ? 'Saving...' : mode === 'edit' ? 'Save Changes' : 'Create Category'}
        </button>
      </form>
    </Modal>
  )
}
